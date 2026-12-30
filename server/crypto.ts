import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

const NONCE = 12;
const TAG = 16;
/** How much longer a sealed record is than what is in it. */
export const SEAL_BYTES = NONCE + TAG;

export type Seal = ReturnType<typeof createSeal>;

/**
 * Encrypts records with AES-256-GCM: a new random nonce first, then the text, then the tag. The
 * kind and id are tied to the record, so one can't be put in the place of another.
 */
export function createSeal(keyBase64: string | undefined) {
	const text = keyBase64?.trim() ?? "";
	const key = Buffer.from(text, "base64");
	// Buffer skips what isn't base64, so the length alone would let a mistyped key through.
	if (key.length !== 32 || key.toString("base64") !== text)
		throw new Error(
			"CANDOR_KEY must be 32 random bytes in base64. scripts/setup.sh makes one, or: openssl rand -base64 32",
		);
	const nameKey = Buffer.from(hkdfSync("sha256", key, "", "candor names", 32));

	function sealBytes(kind: string, id: string, bytes: Uint8Array): Uint8Array {
		const nonce = randomBytes(NONCE);
		const cipher = createCipheriv("aes-256-gcm", key, nonce);
		cipher.setAAD(Buffer.from(`${kind}:${id}`));
		return Buffer.concat([nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
	}
	/** Throws when the record was changed, belongs somewhere else or was sealed with another key. */
	function openBytes(kind: string, id: string, sealed: Uint8Array): Uint8Array {
		if (sealed.length < SEAL_BYTES) throw new Error("A sealed record is too short");
		const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, NONCE), {
			authTagLength: TAG,
		});
		decipher.setAAD(Buffer.from(`${kind}:${id}`));
		decipher.setAuthTag(sealed.subarray(-TAG));
		return Buffer.concat([decipher.update(sealed.subarray(NONCE, -TAG)), decipher.final()]);
	}

	return {
		seal: (kind: string, id: string, text: string) => sealBytes(kind, id, Buffer.from(text)),
		open: (kind: string, id: string, sealed: Uint8Array) =>
			Buffer.from(openBytes(kind, id, sealed)).toString("utf8"),
		sealBytes,
		openBytes,
		/** The same id for the same text each time. Says nothing about the text without the key. */
		idFor(text: string): string {
			const hex = createHmac("sha256", nameKey).update(text).digest("hex");
			return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
		},
	};
}
