import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { type FileHandle, open, rename, rm, stat } from "node:fs/promises";
import { isId } from "../shared/check.ts";
import { SEAL_BYTES, type Seal } from "./crypto.ts";

/** A file is sealed in parts of this size, so a big video never has to be in memory whole. */
const PART = 1 << 20;
const SEALED_PART = PART + SEAL_BYTES;
/** Two bytes at the start: how long the sealed type after them is. */
const LENGTH = 2;

export type Media = ReturnType<typeof createMedia>;
export type OpenMedia = {
	type: string;
	size: number;
	/** The bytes from `start` to `end`, both included. */
	read(start: number, end: number): AsyncGenerator<Uint8Array>;
};

/**
 * Photos, sound and video, one sealed file for each. A name is the id of the media, or the id and
 * ".small" for the little picture beside it.
 */
export function createMedia(dir: string, seal: Seal) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const isName = (name: string) => isId(name.replace(/\.small$/, ""));
	/** Each part knows its number and whether it is the last, so none can be moved or cut off. */
	const part = (name: string, i: number, last: boolean) => `${name}/${i}${last ? "/end" : ""}`;

	async function read(file: FileHandle, from: number, length: number): Promise<Uint8Array> {
		const bytes = new Uint8Array(length);
		const { bytesRead } = await file.read(bytes, 0, length, from);
		return bytes.subarray(0, bytesRead);
	}

	/** Cuts what comes in into parts, and holds one back to know which is the last. */
	async function write(
		file: FileHandle,
		name: string,
		body: AsyncIterable<Uint8Array>,
		max: number,
	): Promise<number> {
		let size = 0;
		let filled = 0;
		let i = 0;
		const buffer = new Uint8Array(PART);
		const put = async (last: boolean) => {
			const id = part(name, i++, last);
			await file.write(seal.sealBytes("media", id, buffer.subarray(0, filled)));
			filled = 0;
		};
		for await (const bytes of body) {
			size += bytes.length;
			if (size > max) return size;
			for (let at = 0; at < bytes.length; ) {
				if (filled === PART) await put(false);
				const taken = Math.min(PART - filled, bytes.length - at);
				buffer.set(bytes.subarray(at, at + taken), filled);
				filled += taken;
				at += taken;
			}
		}
		if (size) await put(true);
		return size;
	}

	return {
		has: async (name: string) => isName(name) && (await Bun.file(`${dir}/${name}`).exists()),

		/** All of it or nothing. `size` is what the phone said it would send, if it did. */
		async save(
			name: string,
			type: string,
			body: AsyncIterable<Uint8Array>,
			max: number,
			size: number | null,
		): Promise<"saved" | "too-big" | "incomplete"> {
			if (!isName(name)) throw new Error("Not the name of a file");
			const temporary = `${dir}/${randomBytes(12).toString("hex")}.new`;
			const file = await open(temporary, "wx", 0o600);
			try {
				const head = seal.seal("media", `${name}/type`, type);
				const length = new Uint8Array(LENGTH);
				new DataView(length.buffer).setUint16(0, head.length);
				await file.write(length);
				await file.write(head);
				const written = await write(file, name, body, max);
				if (written > max) return "too-big";
				if (!written || (size !== null && written !== size)) return "incomplete";
				await file.sync();
				await rename(temporary, `${dir}/${name}`);
				return "saved";
			} finally {
				await file.close();
				await rm(temporary, { force: true });
			}
		},

		async open(name: string): Promise<OpenMedia | null> {
			if (!isName(name)) return null;
			const path = `${dir}/${name}`;
			const about = await stat(path).catch(() => null);
			if (!about) return null;
			const file = await open(path);
			let start: number;
			let type: string;
			try {
				const length = await read(file, 0, LENGTH);
				start = LENGTH + new DataView(length.buffer).getUint16(0);
				const head = await read(file, LENGTH, start - LENGTH);
				type = seal.open("media", `${name}/type`, head);
			} finally {
				await file.close();
			}
			const parts = Math.ceil((about.size - start) / SEALED_PART);
			return {
				type,
				size: about.size - start - parts * SEAL_BYTES,
				async *read(first, end) {
					const file = await open(path);
					try {
						for (let i = Math.floor(first / PART); i <= Math.floor(end / PART); i++) {
							const sealed = await read(file, start + i * SEALED_PART, SEALED_PART);
							const bytes = seal.openBytes("media", part(name, i, i === parts - 1), sealed);
							yield bytes.subarray(Math.max(0, first - i * PART), end + 1 - i * PART);
						}
					} finally {
						await file.close();
					}
				},
			};
		},

		/** The id of every file there is. */
		list: () => [
			...new Set(
				readdirSync(dir)
					.map((name) => name.replace(/\.small$/, ""))
					.filter(isId),
			),
		],
		remove(id: string) {
			if (!isId(id)) return;
			rmSync(`${dir}/${id}`, { force: true });
			rmSync(`${dir}/${id}.small`, { force: true });
		},
		/** What an interrupted upload left. Only when nothing is being uploaded. */
		tidy() {
			for (const name of readdirSync(dir))
				if (name.endsWith(".new")) rmSync(`${dir}/${name}`, { force: true });
		},
	};
}
