import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { anEntry, words } from "../shared/fixtures.ts";
import type { SyncAnswer } from "../shared/sync.ts";
import { createApp } from "./app.ts";
import { createSeal } from "./crypto.ts";
import { openDatabase, type Store } from "./database.ts";
import { createMedia, type Media } from "./media.ts";

const seal = createSeal(randomBytes(32).toString("base64"));
const owner = "me@example.com";
let dir: string;
let store: Store;
let media: Media;
let app: (request: Request) => Promise<Response>;
let toCoach: string[];
beforeEach(() => {
	dir = mkdtempSync(`${tmpdir()}/candor-`);
	store = openDatabase(":memory:", seal);
	media = createMedia(`${dir}/media`, seal);
	toCoach = [];
	const coach = async (_: Request, path: string) => {
		toCoach.push(path);
		return path === "/api/coach/state" ? Response.json({ on: false }) : null;
	};
	const files = new Map([["/index.html", import.meta.path]]);
	app = createApp({ owner, store, media, coach, files });
});
afterEach(() => {
	store.close();
	rmSync(dir, { recursive: true });
});

const ask = (path: string, { headers, ...init }: RequestInit = {}, login: string | null = owner) =>
	app(
		new Request(`http://localhost${path}`, {
			...init,
			headers: { ...(login === null ? {} : { "tailscale-user-login": login }), ...headers },
		}),
	);
const post = (body: string, type = "application/json") =>
	ask("/api/sync", { method: "POST", body, headers: { "content-type": type } });
const put = (path: string, body: Uint8Array<ArrayBuffer> | string, type = "image/jpeg") =>
	ask(`/api/media/${path}`, { method: "PUT", body, headers: { "content-type": type } });
const get = async (path: string, range?: string) => {
	const response = await ask(path, range ? { headers: { range } } : {});
	return { response, bytes: Buffer.from(await response.arrayBuffer()) };
};

test("every address is closed to everybody but the owner", async () => {
	await put("photo", "picture");
	const doors: [string, string][] = [
		["GET", "/"],
		["GET", "/index.html"],
		["GET", "/anything"],
		["POST", "/api/sync"],
		["GET", "/api/export"],
		["GET", "/api/media/photo"],
		["GET", "/api/media/photo/small"],
		["PUT", "/api/media/other"],
		["GET", "/api/coach/state"],
		["POST", "/api/coach/entries/a"],
		["GET", "/api/anything"],
	];
	for (const [method, path] of doors)
		for (const login of [null, "", "someone@example.com", `${owner}.org`, `x${owner}`]) {
			const response = await ask(path, { method }, login);
			expect([path, login, response.status]).toEqual([path, login, 403]);
			expect(await response.text()).not.toContain(owner);
		}
	expect(toCoach).toEqual([]);
	expect(media.list()).toEqual(["photo"]);
	expect((await ask("/", {}, "Me@Example.com")).status).toBe(200);
	expect((await ask("/api/health", {}, null)).status).toBe(200);
});

test("only under its own names, so that another website can't point its name here", async () => {
	const at = async (host: string) =>
		(await app(new Request(`http://${host}/`, { headers: { "tailscale-user-login": owner } })))
			.status;
	for (const host of ["localhost:3340", "127.0.0.1:3340", "[::1]:3340", "box.tail-net.ts.net:8452"])
		expect([host, await at(host)]).toEqual([host, 200]);
	for (const host of ["evil.example", "ts.net.evil.example", "box.ts.net.evil.example", "xts.net"])
		expect([host, await at(host)]).toEqual([host, 403]);
});

test("without an owner it doesn't start", () => {
	expect(() => createApp({ owner: " ", store, media, files: new Map() })).toThrow("CANDOR_OWNER");
});

test("an entry goes in and comes out", async () => {
	const body = { since: null, entries: [{ base: 0, entry: anEntry("a") }], gone: [], journals: [] };
	expect((await post(JSON.stringify(body))).status).toBe(200);
	const answer: SyncAnswer = await (await post(JSON.stringify({ ...body, entries: [] }))).json();
	expect(answer.entries).toEqual([{ rev: 1, entry: anEntry("a") }]);
});

test("one bad entry doesn't hold up the others", async () => {
	const bad = { ...anEntry("bad"), doc: { type: "script" } };
	const entries = [bad, anEntry("good")].map((entry) => ({ base: 0, entry }));
	const response = await post(JSON.stringify({ since: null, entries, gone: [], journals: [] }));
	const answer: SyncAnswer = await response.json();
	expect(answer.refused).toEqual(["bad"]);
	expect(answer.saved.map((one) => one.id)).toEqual(["good"]);
});

test("nonsense is refused, without saying the words back", async () => {
	for (const body of ["", "null", "[]", "{}", '{"since":null,"secret words'])
		expect((await post(body)).status).toBe(400);
	expect(await (await post('{"secret words')).text()).not.toContain("secret");
	expect((await post("{}", "text/plain")).status).toBe(415);
	expect((await post(" ".repeat(8_000_001))).status).toBe(413);
});

test("a big file comes back the same, whole and in parts, and isn't readable on the disk", async () => {
	const text = "a very private sentence. ";
	const bytes = new Uint8Array(Buffer.from(text.repeat(Math.ceil(2_600_000 / text.length))));
	expect((await put("video", bytes, "video/mp4")).status).toBe(200);
	const whole = await get("/api/media/video");
	expect(whole.response.headers.get("content-type")).toBe("video/mp4");
	expect(whole.bytes.equals(bytes)).toBe(true);

	const size = bytes.length;
	const mega = 1 << 20;
	for (const [range, from, to] of [
		["bytes=0-1", 0, 1],
		[`bytes=${mega - 2}-${mega + 2}`, mega - 2, mega + 2],
		[`bytes=${mega}-${mega}`, mega, mega],
		[`bytes=${2 * mega + 5}-`, 2 * mega + 5, size - 1],
		["bytes=-7", size - 7, size - 1],
		[`bytes=5-${size * 2}`, 5, size - 1],
	] as const) {
		const { response, bytes: part } = await get("/api/media/video", range);
		expect(response.status).toBe(206);
		expect(response.headers.get("content-range")).toBe(`bytes ${from}-${to}/${size}`);
		expect(part.equals(bytes.subarray(from, to + 1))).toBe(true);
	}
	expect((await get("/api/media/video", `bytes=${size}-`)).response.status).toBe(416);
	expect(readFileSync(`${dir}/media/video`).includes("private")).toBe(false);
	expect(readFileSync(`${dir}/media/video`).includes("video/mp4")).toBe(false);
});

test("a file of exactly one part, and one byte more", async () => {
	for (const size of [1, 1 << 20, (1 << 20) + 1]) {
		const bytes = new Uint8Array(randomBytes(size));
		await put(`f${size}`, bytes);
		expect((await get(`/api/media/f${size}`)).bytes.equals(bytes)).toBe(true);
	}
});

test("a file that was cut off, swapped or renamed is not shown", async () => {
	const bytes = new Uint8Array(randomBytes(3 << 20));
	await put("a", bytes);
	const path = `${dir}/media/a`;
	const file = readFileSync(path);
	const fails = async (name = "a") => {
		const opened = await media.open(name).catch(() => null);
		if (!opened) return;
		const all = async () => {
			for await (const _ of opened.read(0, opened.size - 1));
		};
		expect(all()).rejects.toThrow();
	};
	writeFileSync(path, file.subarray(0, -((1 << 20) + 28))); // the last part is missing
	await fails();
	writeFileSync(path, file.subarray(0, -5));
	await fails();
	writeFileSync(`${dir}/media/b`, file);
	await fails("b");
});

test("only photos, sound and video of a sane size", async () => {
	expect((await put("a", "<script>", "text/html")).status).toBe(415);
	expect((await put("a", "<svg/>", "image/svg+xml")).status).toBe(415);
	expect((await put("a/small", "x", "video/mp4")).status).toBe(415);
	expect((await put("a/small", new Uint8Array(2_000_001))).status).toBe(413);
	expect((await put("a", "")).status).toBe(400);
	expect((await put("a", "x", "audio/mp4;codecs=mp4a.40.2")).status).toBe(200);
	expect(readdirSync(`${dir}/media`)).toEqual(["a"]);
});

test("an upload that stops half way leaves nothing", async () => {
	async function* half() {
		yield new Uint8Array(1000);
		throw new Error("network");
	}
	expect(media.save("a", "video/mp4", half(), 5000, null)).rejects.toThrow();
	async function* short() {
		yield new Uint8Array(1000);
	}
	expect(await media.save("a", "video/mp4", short(), 5000, 2000)).toBe("incomplete");
	expect(await media.save("a", "video/mp4", short(), 500, null)).toBe("too-big");
	expect(readdirSync(`${dir}/media`)).toEqual([]);
});

test("the same file again is not written over", async () => {
	await put("a", "first");
	expect((await put("a", "second")).status).toBe(200);
	expect((await get("/api/media/a")).bytes.toString()).toBe("first");
});

test("no way out of the folder", async () => {
	writeFileSync(`${dir}/secret`, "x");
	for (const path of [
		"..%2fsecret",
		"../secret",
		"%2e%2e/secret",
		"a/../../secret",
		".small",
		"A",
	]) {
		expect((await get(`/api/media/${path}`)).response.status).toBe(404);
		expect((await put(path, "x")).status).toBe(404);
	}
	expect(await media.open("../secret")).toBeNull();
	expect(media.save("../x", "image/jpeg", (async function* () {})(), 5, null)).rejects.toThrow();
	media.remove("../secret");
	expect(readFileSync(`${dir}/secret`, "utf8")).toBe("x");
});

test("the export can be unpacked and read", async () => {
	const photo = { id: "p", kind: "photo" as const, type: "image/jpeg" };
	const lost = { id: "lost", kind: "sound" as const, type: "audio/mp4" };
	await put("p", "picture bytes");
	const entry = anEntry("a", {
		title: "Rain & <sun>",
		doc: words("Hello <script>alert(1)</script>"),
		media: [photo, lost],
		mood: 2,
	});
	const entries = [entry, anEntry("b", { deleted: 5 })].map((entry) => ({ base: 0, entry }));
	store.sync({ since: null, entries, gone: [], journals: [] });
	const { response, bytes } = await get("/api/export");
	expect(response.headers.get("content-type")).toBe("application/zip");
	writeFileSync(`${dir}/journal.zip`, bytes);
	const unzip = Bun.spawnSync([
		"python3",
		"-Ic",
		"import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])",
		`${dir}/journal.zip`,
		`${dir}/out`,
	]);
	expect(unzip.stderr.toString()).toBe("");
	const page = readFileSync(`${dir}/out/journal.html`, "utf8");
	expect(page).toContain("Rain &#38; &#60;sun&#62;");
	expect(page).not.toContain("<script");
	expect(page).toContain('src="media/2027-01-04-1.jpg"');
	expect(readFileSync(`${dir}/out/media/2027-01-04-1.jpg`, "utf8")).toBe("picture bytes");
	const json = JSON.parse(readFileSync(`${dir}/out/journal.json`, "utf8"));
	expect(json.entries).toHaveLength(1);
	expect(json.entries[0].media[1].file).toBeNull();
});

test("the coach gets its own requests, and the page comes with a strict policy", async () => {
	expect(await (await ask("/api/coach/state")).json()).toEqual({ on: false });
	expect((await ask("/api/coach/nothing")).status).toBe(404);
	const page = await ask("/");
	expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
	expect((await ask("/other")).status).toBe(404);
});
