import { existsSync } from "node:fs";
import { MAX_VIDEO_BYTES } from "../shared/sync.ts";
import { createApp } from "./app.ts";
import { createSeal } from "./crypto.ts";
import { openDatabase } from "./database.ts";
import { createMedia } from "./media.ts";

const root = `${import.meta.dir}/..`;
const { HOST = "127.0.0.1", PORT = "3340", DATA_DIR = `${root}/data` } = process.env;

process.umask(0o077);

const files = new Map<string, string>();
// While developing there may be no built page.
if (existsSync(`${root}/dist`))
	for (const path of new Bun.Glob("**/*").scanSync(`${root}/dist`))
		files.set(`/${path}`, `${root}/dist/${path}`);

function start() {
	const seal = createSeal(process.env.CANDOR_KEY);
	const store = openDatabase(`${DATA_DIR}/candor.db`, seal);
	const media = createMedia(`${DATA_DIR}/media`, seal);
	media.tidy();
	const app = createApp({ owner: process.env.CANDOR_OWNER ?? "", store, media, files });
	return { store, media, app };
}

let parts: ReturnType<typeof start>;
try {
	parts = start();
} catch (error) {
	// A wrong setting: say what, without the trace. None of the messages hold the key.
	console.error(`Candor can't start: ${error instanceof Error ? error.message : error}`);
	process.exit(1);
}
const { store, media, app } = parts;

/** Only where it went wrong: the message of an error can hold a piece of what was written. */
function log(error: unknown) {
	const { name = "Error", stack = "" } = error instanceof Error ? error : {};
	const lines = stack.split("\n").filter((line) => /^\s+at /.test(line));
	console.error([name, ...lines].join("\n"));
}

function sweep() {
	try {
		store.removeExpired(Date.now());
		for (const id of store.unusedMedia(media.list(), Date.now())) media.remove(id);
	} catch (error) {
		log(error);
	}
}
sweep();
setInterval(sweep, 6 * 3_600_000);

const server = Bun.serve({
	hostname: HOST,
	port: Number(PORT),
	maxRequestBodySize: MAX_VIDEO_BYTES + 1000,
	// A phone on a slow network can be quiet for a while in the middle of a video.
	idleTimeout: 120,
	fetch: app,
	error(error) {
		log(error);
		return Response.json({ error: "server" }, { status: 500 });
	},
});
console.log(`Candor on ${server.url}`);

for (const signal of ["SIGINT", "SIGTERM"] as const)
	process.on(signal, () => {
		store.close();
		process.exit();
	});
