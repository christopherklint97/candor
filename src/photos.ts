import { TYPES } from "../shared/check.ts";
import type { Media } from "../shared/entry.ts";
import { MAX_VIDEO_BYTES } from "../shared/sync.ts";
import { smallOf } from "./files.ts";
import { files } from "./here.ts";

const WHOLE = 2048;
const SMALL = 1000;

export type Problem = "too-big" | "unreadable" | "no-room";

type Drawable = { source: CanvasImageSource; width: number; height: number };

/** Drawn anew, so nothing of the camera's notes is left, such as the place. */
async function draw({ source, width, height }: Drawable, longest: number, quality: number) {
	const scale = Math.min(1, longest / Math.max(width, height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("No canvas");
	// Behind what is see-through.
	context.fillStyle = "white";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.imageSmoothingQuality = "high";
	context.drawImage(source, 0, 0, canvas.width, canvas.height);
	const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", quality));
	const size = { width: canvas.width, height: canvas.height };
	// The iPhone gives the memory back only when the canvas is small.
	canvas.width = canvas.height = 0;
	if (!blob) throw new Error("No picture");
	return { blob, ...size };
}

async function addPhoto(file: Blob): Promise<Media> {
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const picture = { source: image, width: image.naturalWidth, height: image.naturalHeight };
		const whole = await draw(picture, WHOLE, 0.85);
		const small = await draw(picture, SMALL, 0.75);
		const id = crypto.randomUUID();
		await save([
			[id, whole.blob, "image/jpeg"],
			[smallOf(id), small.blob, "image/jpeg"],
		]);
		const { width, height } = whole;
		return { id, kind: "photo", type: "image/jpeg", width, height };
	} finally {
		URL.revokeObjectURL(url);
	}
}

const once = (element: HTMLVideoElement, event: string, ms: number) =>
	new Promise<void>((done, fail) => {
		const timer = setTimeout(fail, ms);
		element.addEventListener(
			event,
			() => {
				clearTimeout(timer);
				done();
			},
			{ once: true },
		);
		element.addEventListener("error", fail, { once: true });
	});

async function addVideo(file: File): Promise<Media> {
	const url = URL.createObjectURL(file);
	const id = crypto.randomUUID();
	const type = file.type.split(";")[0] ?? "";
	const media: Media = { id, kind: "video", type };
	const video = document.createElement("video");
	try {
		video.muted = true;
		video.playsInline = true;
		video.preload = "auto";
		video.src = url;
		await once(video, "loadedmetadata", 8000);
		media.width = video.videoWidth;
		media.height = video.videoHeight;
		if (Number.isFinite(video.duration)) media.seconds = Math.round(video.duration);
		// The iPhone loads a picture only when it has to go somewhere.
		video.currentTime = Math.min(0.5, (video.duration || 0) / 2);
		await once(video, "seeked", 5000);
		const { videoWidth: width, videoHeight: height } = video;
		const { blob } = await draw({ source: video, width, height }, SMALL, 0.75);
		await save([[smallOf(id), blob, "image/jpeg"]]);
	} catch {
		// Without a picture it can still be played.
	} finally {
		video.removeAttribute("src");
		video.load();
		URL.revokeObjectURL(url);
	}
	await save([[id, file, type]]);
	return media;
}

async function save(all: [name: string, blob: Blob, type: string][]) {
	try {
		for (const [name, blob, type] of all) await files.add(name, blob, type);
	} catch {
		throw "no-room" satisfies Problem;
	}
}

/** Keeps a photo or video on this phone, ready for an entry. */
export async function addPicture(file: File): Promise<Media | Problem> {
	try {
		if (!file.type.startsWith("video/")) return await addPhoto(file);
		if (file.size > MAX_VIDEO_BYTES) return "too-big";
		if (!TYPES.video.includes(file.type.split(";")[0] ?? "")) return "unreadable";
		return await addVideo(file);
	} catch (error) {
		return error === "no-room" ? error : "unreadable";
	}
}

export async function addSound(blob: Blob, seconds: number): Promise<Media | Problem> {
	const type = blob.type.split(";")[0] ?? "";
	if (!TYPES.sound.includes(type) || !blob.size) return "unreadable";
	const id = crypto.randomUUID();
	try {
		await save([[id, blob, type]]);
	} catch {
		return "no-room";
	}
	return { id, kind: "sound", type, seconds: Math.max(1, Math.round(seconds)) };
}
