import { isId, TYPES } from "../shared/check.ts";
import { MAX_SYNC_BYTES, MAX_VIDEO_BYTES } from "../shared/sync.ts";
import type { Store } from "./database.ts";
import { exportJournal } from "./export.ts";
import type { Media, OpenMedia } from "./media.ts";
import { readSync } from "./requests.ts";

type Parts = {
	/** The one Tailscale login that may come in. */
	owner: string;
	store: Store;
	media: Media;
	/** Gets every request to /api/coach/, after the owner check. Null when it knows no such path. */
	coach?: (request: Request, path: string) => Promise<Response | null>;
	/** The built page: path to file. */
	files: Map<string, string>;
};

const SECURITY = {
	// connect-src is 'self' too: the page can't send anything anywhere but here.
	"content-security-policy":
		"default-src 'self'; media-src 'self' blob:; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
	"permissions-policy": "microphone=(self), camera=(self), geolocation=()",
	"referrer-policy": "no-referrer",
	"x-content-type-options": "nosniff",
};

/** `tailscale serve` passes the name it was asked for: always one of Tailscale's. */
const OWN_NAMES = /^(localhost|127\.0\.0\.1|\[::1\]|[\w.-]+\.ts\.net)$/i;

const reply = (body: unknown, status = 200) =>
	Response.json(body, { status, headers: { ...SECURITY, "cache-control": "no-store" } });
const refuse = (status: number, error: string) => reply({ error }, status);

/** The bytes a request asks for. Null for all of them, "none" when there are no such bytes. */
export function readRange(range: string | null, size: number) {
	const [, from = "", to = ""] = range?.match(/^bytes=(\d{0,15})-(\d{0,15})$/) ?? [];
	if (!from && !to) return null;
	// Without a first byte, the number is how many to take from the end.
	const start = from ? Number(from) : Math.max(0, size - Number(to));
	const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
	return start > end ? "none" : { start, end };
}

type Content = {
	type: string;
	size: number;
	read(start: number, end: number): BodyInit | Promise<BodyInit>;
};

/** The iPhone plays no sound or video from a server that can't send a part of a file. */
async function send(
	content: Content,
	headers: { [name: string]: string },
	range: string | null,
): Promise<Response> {
	const { type, size } = content;
	const all = { ...SECURITY, ...headers, "accept-ranges": "bytes", "content-type": type };
	const part = readRange(range, size);
	if (part === "none")
		return new Response(null, {
			status: 416,
			headers: { ...SECURITY, "content-range": `bytes */${size}` },
		});
	const { start, end } = part ?? { start: 0, end: size - 1 };
	return new Response(await content.read(start, end), {
		status: part ? 206 : 200,
		headers: {
			...all,
			...(part ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
		},
	});
}

function stream(parts: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
	return new ReadableStream({
		async pull(controller) {
			const { value, done } = await parts.next();
			if (done) controller.close();
			else controller.enqueue(value);
		},
		async cancel() {
			await parts.return(undefined);
		},
	});
}

/** Whole when it is small, so that its length is known. A big one is sent while it is opened. */
async function readMedia(file: OpenMedia, start: number, end: number): Promise<BodyInit> {
	const parts = file.read(start, end);
	if (end - start >= 4_000_000) return stream(parts);
	return new Blob(await Array.fromAsync(parts, (bytes) => Uint8Array.from(bytes)));
}

const ALL_TYPES = Object.values(TYPES).flat();
const MAX_SMALL_BYTES = 2_000_000;

export function createApp({ owner, store, media, coach, files }: Parts) {
	const wanted = owner.trim().toLowerCase();
	if (!wanted)
		throw new Error("CANDOR_OWNER must be the Tailscale login that may open the journal");

	async function takeMedia(request: Request, name: string, small: boolean): Promise<Response> {
		const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
		// None of these can be sent by another website without asking first, and nothing here says yes.
		if (!(small ? TYPES.photo : ALL_TYPES).includes(type)) return refuse(415, "unknown-type");
		const max = small ? MAX_SMALL_BYTES : MAX_VIDEO_BYTES;
		const length = request.headers.get("content-length");
		if (Number(length) > max) return refuse(413, "too-big");
		// An id is only ever used once, so this is the same file again after a lost answer.
		if (await media.has(name)) return reply({ ok: true });
		if (!request.body) return refuse(400, "empty");
		const result = await media.save(
			name,
			type,
			request.body,
			max,
			length === null ? null : Number(length),
		);
		if (result === "too-big") return refuse(413, result);
		return result === "saved" ? reply({ ok: true }) : refuse(400, result);
	}

	return async function handle(request: Request): Promise<Response> {
		const { pathname: path, hostname } = new URL(request.url);
		const { method, headers } = request;
		if (path === "/api/health") return reply({ ok: true });
		// A website that lets its own name point here could else write the header below itself.
		if (!OWN_NAMES.test(hostname)) return refuse(403, "closed");

		// Tailscale puts this on every request from a person on its network and removes one that was
		// sent along. A wrong setup shows a closed door instead of the journal.
		if (headers.get("tailscale-user-login")?.trim().toLowerCase() !== wanted)
			return path.startsWith("/api/")
				? refuse(403, "closed")
				: new Response("This journal is closed to you.\n", {
						status: 403,
						headers: { ...SECURITY, "cache-control": "no-store" },
					});

		if (!path.startsWith("/api/")) {
			const file = files.get(path === "/" ? "/index.html" : path);
			if (!file || method !== "GET") return refuse(404, "not-found");
			const cache = path.startsWith("/assets/")
				? "public, max-age=31536000, immutable"
				: "no-cache";
			const content = Bun.file(file);
			return send(
				{
					type: content.type,
					size: content.size,
					read: (start, end) => content.slice(start, end + 1),
				},
				{ "cache-control": cache },
				headers.get("range"),
			);
		}

		if (path === "/api/coach" || path.startsWith("/api/coach/"))
			return (await coach?.(request, path)) ?? refuse(404, "not-found");

		if (path === "/api/sync" && method === "POST") {
			// No other website can send this type without asking first.
			if (headers.get("content-type") !== "application/json") return refuse(415, "not-json");
			if (Number(headers.get("content-length")) > MAX_SYNC_BYTES) return refuse(413, "too-big");
			const body = await request.text();
			if (body.length > MAX_SYNC_BYTES) return refuse(413, "too-big");
			let json: unknown = null;
			try {
				json = JSON.parse(body);
			} catch {
				// Falls through to the refusal. The error would hold a piece of the text.
			}
			const read = readSync(json);
			if (!read) return refuse(400, "not-understood");
			return reply({ ...store.sync(read.request), refused: read.refused });
		}

		if (path === "/api/export" && method === "GET") {
			const day = new Date().toISOString().slice(0, 10);
			return new Response(stream(exportJournal(store, media)), {
				headers: {
					...SECURITY,
					"cache-control": "no-store",
					"content-type": "application/zip",
					"content-disposition": `attachment; filename="journal-${day}.zip"`,
				},
			});
		}

		const [, id, small] = path.match(/^\/api\/media\/([^/]+)(\/small)?$/) ?? [];
		if (id && isId(id)) {
			const name = small ? `${id}.small` : id;
			if (method === "PUT") return takeMedia(request, name, Boolean(small));
			if (method === "GET") {
				const file = await media.open(name);
				if (!file) return refuse(404, "not-found");
				return send(
					{ ...file, read: (start, end) => readMedia(file, start, end) },
					// The file behind an id never changes. Only this browser may keep it.
					{ "cache-control": "private, max-age=31536000, immutable" },
					headers.get("range"),
				);
			}
		}
		return refuse(404, "not-found");
	};
}
