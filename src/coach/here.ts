import { useEffect, useSyncExternalStore } from "react";
import { createCoachClient } from "./client.ts";

export const coach = createCoachClient();

/** What the coach has said so far. Asks the server again each time it comes on the screen. */
export function useCoach() {
	useEffect(() => {
		const look = () => {
			if (document.visibilityState === "visible") void coach.load();
		};
		look();
		document.addEventListener("visibilitychange", look);
		return () => document.removeEventListener("visibilitychange", look);
	}, []);
	return useSyncExternalStore(coach.subscribe, coach.get);
}
