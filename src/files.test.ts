import { expect, test } from "bun:test";
import type { Media } from "../shared/entry.ts";
import { anEntry } from "../shared/fixtures.ts";
import type { FileDisk, KeptFile } from "./disk.ts";
import { createFiles } from "./files.ts";

const media = (id: string, kind: Media["kind"]): Media => ({ id, kind, type: "x" });
const entry = anEntry("a", {
	media: [media("film", "video"), media("photo", "photo"), media("song", "sound")],
});

function phone() {
	const kept = new Map<string, KeptFile>();
	const unsent = new Set<string>();
	const disk: FileDisk = {
		names: async () => ({ here: [...kept.keys()], unsent: [...unsent] }),
		read: async (name) => kept.get(name),
		async save(name, file, isNew) {
			kept.set(name, file);
			if (isNew) unsent.add(name);
		},
		async sent(name, forget) {
			unsent.delete(name);
			if (forget) kept.delete(name);
		},
		async forget(names) {
			for (const name of names) {
				kept.delete(name);
				unsent.delete(name);
			}
		},
	};
	const server: string[] = [];
	const network = { up: true, refuse: "" };
	const files = createFiles({
		disk,
		async put(name) {
			if (!network.up) throw new Error("no network");
			if (network.refuse === name) return "no";
			server.push(name);
			return "ok";
		},
		async get(name) {
			if (!network.up) throw new Error("no network");
			return server.includes(name) ? { type: "image/jpeg", bytes: new ArrayBuffer(1) } : null;
		},
	});
	return { files, kept, unsent, server, network };
}
const all = ["film", "film/small", "photo", "photo/small", "song"];
async function filled() {
	const one = phone();
	for (const name of all) await one.files.add(name, new Blob(["x"]), "x");
	return one;
}

test("photos and sound go before the entry, the video after it", async () => {
	const { files, server, kept } = await filled();
	await files.sendFor([entry]);
	expect(server).toEqual(["film/small", "photo", "photo/small", "song"]);
	await files.sendRest([entry]);
	expect(server).toContain("film");
	// Only the little pictures stay on the phone.
	expect([...kept.keys()]).toEqual(["film/small", "photo/small"]);
	expect(all.some(files.isUnsent)).toBe(false);
});

test("without a network everything stays on the phone", async () => {
	const { files, kept, network } = await filled();
	network.up = false;
	expect(files.sendFor([entry])).rejects.toThrow();
	expect(kept.size).toBe(5);
	expect(all.every(files.isUnsent)).toBe(true);
});

test("a file the server won't take stays here and holds nothing up", async () => {
	const { files, kept, network, server } = await filled();
	network.refuse = "photo";
	await files.sendFor([entry]);
	expect(kept.has("photo")).toBe(true);
	expect(server).toContain("song");
});

test("another phone gets the little pictures once", async () => {
	const { files, server, kept } = phone();
	server.push("photo/small");
	await files.getSmall([entry]);
	expect([...kept.keys()]).toEqual(["photo/small"]);
	expect(files.isHere("film/small")).toBe(false);
});

test("what no entry uses is cleared", async () => {
	const { files, kept } = await filled();
	await files.tidy([anEntry("a", { media: [media("song", "sound")] })]);
	expect([...kept.keys()]).toEqual(["song"]);
});
