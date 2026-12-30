import { useEffect, useRef, useState } from "react";
import type { Media } from "../shared/entry.ts";
import { Icon } from "./icons.tsx";
import { lengthOf } from "./Media.tsx";
import { addSound } from "./photos.ts";
import { say } from "./ui.tsx";

/** The iPhone records mp4 and other browsers webm. */
const TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"];
const BARS = 34;

type Props = { onSound(media: Media): void; onClose(): void };

/** Records from the moment it is shown until "Stop", or until the app goes to the background. */
export function Recorder({ onSound, onClose }: Props) {
	const [seconds, setSeconds] = useState<number | null>(null);
	const [levels, setLevels] = useState<number[]>([]);
	const recorder = useRef<MediaRecorder | null>(null);
	const stop = useRef<(keep: boolean) => void>(onClose);
	const on = useRef({ onSound, onClose });
	on.current = { onSound, onClose };

	useEffect(() => {
		let ended = false;
		let keep = true;
		let timer: ReturnType<typeof setInterval> | undefined;
		let stream: MediaStream | undefined;
		let sound: AudioContext | undefined;

		async function start() {
			try {
				stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			} catch {
				if (ended) return;
				say("Candor may not use the microphone. Allow it in the phone’s settings.");
				on.current.onClose();
				return;
			}
			if (ended) return release();
			const type = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
			const made = new MediaRecorder(stream, {
				...(type ? { mimeType: type } : {}),
				audioBitsPerSecond: 64_000,
			});
			recorder.current = made;
			const pieces: Blob[] = [];
			const began = performance.now();
			made.addEventListener("dataavailable", (event) => pieces.push(event.data));
			made.addEventListener("stop", async () => {
				release();
				if (!keep) return;
				const length = (performance.now() - began) / 1000;
				const result = await addSound(new Blob(pieces, { type: made.mimeType }), length);
				if (typeof result === "string") say("The recording could not be saved.");
				else on.current.onSound(result);
				on.current.onClose();
			});
			// In pieces, so that what was said is there also when the phone stops it halfway.
			made.start(1000);

			sound = new AudioContext();
			const listener = sound.createAnalyser();
			listener.fftSize = 512;
			sound.createMediaStreamSource(stream).connect(listener);
			const wave = new Float32Array(listener.fftSize);
			setSeconds(0);
			timer = setInterval(() => {
				listener.getFloatTimeDomainData(wave);
				const loud = Math.sqrt(wave.reduce((sum, value) => sum + value * value, 0) / wave.length);
				setLevels((levels) => [...levels.slice(1 - BARS), Math.min(1, loud * 6)]);
				setSeconds((performance.now() - began) / 1000);
			}, 100);
		}
		function release() {
			clearInterval(timer);
			for (const track of stream?.getTracks() ?? []) track.stop();
			void sound?.close();
			sound = undefined;
		}
		stop.current = (save) => {
			keep = save;
			if (recorder.current?.state === "recording") recorder.current.stop();
			else on.current.onClose();
			if (!save) on.current.onClose();
		};
		// The phone cuts the microphone off in the background, so what is there is kept.
		const hidden = () => {
			if (document.visibilityState === "hidden") stop.current(true);
		};
		document.addEventListener("visibilitychange", hidden);
		void start();
		return () => {
			ended = true;
			document.removeEventListener("visibilitychange", hidden);
			if (recorder.current?.state === "recording") recorder.current.stop();
			else release();
			recorder.current = null;
		};
	}, []);

	return (
		<section aria-label="Recording" className="flex min-h-[56px] items-center gap-2 px-1.5">
			<button
				type="button"
				onClick={() => stop.current(false)}
				className="min-h-[44px] rounded-full px-3 text-[0.95rem] font-semibold text-quiet"
			>
				Cancel
			</button>
			<div
				className="flex h-[36px] min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden"
				aria-hidden="true"
			>
				{levels.map((level, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: bars without any identity
						key={i}
						className="w-[3px] flex-none rounded-full bg-accent"
						style={{ height: `${10 + level * 90}%` }}
					/>
				))}
			</div>
			<span className="w-[3.2em] text-right text-[0.95rem] tabular-nums" role="timer">
				{seconds === null ? "…" : lengthOf(seconds)}
			</span>
			<button
				type="button"
				aria-label="Stop and keep the recording"
				disabled={seconds === null}
				onClick={() => stop.current(true)}
				className="flex size-[44px] flex-none items-center justify-center rounded-full bg-problem text-page disabled:opacity-50"
			>
				<Icon name="stop" className="size-6" />
			</button>
		</section>
	);
}
