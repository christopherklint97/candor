import type { SyncAnswer, SyncRequest } from "../shared/sync.ts";
import type { KeptFile } from "./disk.ts";
import { addressOf } from "./files.ts";
import { Refusal } from "./store.ts";

export async function sendSync(request: SyncRequest): Promise<SyncAnswer> {
	const response = await fetch("/api/sync", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(request),
		signal: AbortSignal.timeout(30_000),
	});
	if (!response.ok) throw new Refusal(response.status);
	return response.json();
}

export async function putFile(name: string, { type, bytes }: KeptFile): Promise<"ok" | "no"> {
	const response = await fetch(addressOf(name), {
		method: "PUT",
		headers: { "content-type": type },
		body: bytes,
		// At least a minute, and a second for each 50 kB: a big video on a slow network takes long.
		signal: AbortSignal.timeout(60_000 + bytes.byteLength / 50),
	});
	if (response.ok) return "ok";
	if (response.status === 413 || response.status === 415) return "no";
	throw new Refusal(response.status);
}

export async function getFile(name: string): Promise<KeptFile | null> {
	const response = await fetch(addressOf(name), { signal: AbortSignal.timeout(30_000) });
	if (response.status === 404) return null;
	if (!response.ok) throw new Refusal(response.status);
	return {
		type: response.headers.get("content-type") ?? "",
		bytes: await response.arrayBuffer(),
	};
}
