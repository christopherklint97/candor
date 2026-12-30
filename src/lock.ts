import { useSyncExternalStore } from "react";
import { readSetting, writeSetting } from "./settings.ts";

/**
 * The screen lock: asks for the face, finger or code of whoever holds the phone, with a passkey
 * that never leaves it. It keeps out somebody who borrows the phone. It is no login and hides
 * nothing from somebody who can read the phone's storage: the check happens in the page.
 */
type Lock = {
	/** Which passkey, in base64url. */
	id: string;
	/** Minutes in the background before it asks again. */
	after: number;
};
export const AFTER = [0, 1, 5, 15] as const;
const NAME = "candor:lock";

function read(): Lock | null {
	try {
		const { id, after } = JSON.parse(readSetting(NAME) ?? "null") ?? {};
		return typeof id === "string" ? { id, after: Number(after) || 0 } : null;
	} catch {
		return null;
	}
}

const listeners = new Set<() => void>();
let lock = read();
let locked = lock !== null;
/** When the app went to the background. */
let leftAt: number | null = null;

function changed() {
	for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => void listeners.delete(listener);
};
export const useLock = () => useSyncExternalStore(subscribe, () => lock);
export const useLocked = () => useSyncExternalStore(subscribe, () => locked);

function setLock(next: Lock | null) {
	lock = next;
	writeSetting(NAME, next && JSON.stringify(next));
	changed();
}

const bytes = (text: string) =>
	Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) =>
		letter.charCodeAt(0),
	);
const encode = (bytes: ArrayBuffer) =>
	btoa(String.fromCharCode(...new Uint8Array(bytes)))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

/** Whether this device can ask for a face, a finger or its code. */
export async function canLock(): Promise<boolean> {
	try {
		return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
	} catch {
		return false;
	}
}

/** Makes the passkey. False when it was refused or closed. */
export async function turnOn(): Promise<boolean> {
	try {
		const made = await navigator.credentials.create({
			publicKey: {
				rp: { name: "Candor" },
				user: { id: challenge(), name: "Candor lock", displayName: "Candor lock" },
				challenge: challenge(),
				pubKeyCredParams: [
					{ type: "public-key", alg: -7 },
					{ type: "public-key", alg: -257 },
				],
				authenticatorSelection: {
					authenticatorAttachment: "platform",
					residentKey: "preferred",
					userVerification: "required",
				},
				timeout: 60_000,
			},
		});
		if (!(made instanceof PublicKeyCredential)) return false;
		setLock({ id: encode(made.rawId), after: 1 });
		return true;
	} catch {
		return false;
	}
}

/** Asks whoever holds the phone to show who they are. */
async function ask({ id }: Lock): Promise<boolean> {
	const asked = challenge();
	try {
		const answer = await navigator.credentials.get({
			publicKey: {
				challenge: asked,
				allowCredentials: [{ type: "public-key", id: bytes(id), transports: ["internal"] }],
				userVerification: "required",
				timeout: 60_000,
			},
		});
		if (!(answer instanceof PublicKeyCredential) || encode(answer.rawId) !== id) return false;
		const response = answer.response as AuthenticatorAssertionResponse;
		const about = JSON.parse(new TextDecoder().decode(response.clientDataJSON));
		// The third bit says that a face, finger or code was checked, not only a button pressed.
		const checked = ((new Uint8Array(response.authenticatorData)[32] ?? 0) & 4) !== 0;
		return checked && about.challenge === encode(asked.buffer) && about.origin === location.origin;
	} catch {
		return false;
	}
}

export async function unlock(): Promise<boolean> {
	if (lock && !(await ask(lock))) return false;
	locked = false;
	uncover();
	changed();
	return true;
}
export async function turnOff(): Promise<boolean> {
	if (lock && !(await ask(lock))) return false;
	setLock(null);
	return true;
}
export const setAfter = (after: number) => {
	if (lock) setLock({ ...lock, after });
};

const root = document.documentElement;
function cover() {
	if (lock) root.dataset.covered = "";
}
function uncover() {
	if (!locked) delete root.dataset.covered;
}

/** Covers the page when the app goes to the background and locks it when it was there too long. */
export function watchLock() {
	if (locked) cover();
	const touch = matchMedia("(hover: none)").matches;
	function leave() {
		if (!lock) return;
		cover();
		leftAt ??= Date.now();
	}
	function come() {
		if (leftAt !== null && lock && Date.now() - leftAt >= lock.after * 60_000 && !locked) {
			locked = true;
			changed();
		}
		leftAt = null;
		uncover();
	}
	document.addEventListener("visibilitychange", () =>
		document.visibilityState === "hidden" ? leave() : come(),
	);
	window.addEventListener("pagehide", leave);
	window.addEventListener("pageshow", () => {
		if (document.visibilityState === "visible") come();
	});
	// The app switcher takes the focus before the page is hidden, and that is when the phone takes
	// its picture. On a computer the focus moves all the time and covering would only disturb.
	if (touch) {
		window.addEventListener("blur", cover);
		window.addEventListener("focus", uncover);
		// Should the focus not come back, a touch does.
		window.addEventListener("pointerdown", uncover);
	}
}
