import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { catchUp, openJournal, store } from "./here.ts";
import { watchLock } from "./lock.ts";
import "./styles.css";
import { keepUpToDate } from "./update.ts";
import { followKeyboard } from "./viewport.ts";

watchLock();
followKeyboard();
void openJournal();
window.addEventListener("online", catchUp);
document.addEventListener("visibilitychange", () => void catchUp());
// An app that stays open on a computer hears of the phone too, and what failed is tried again.
setInterval(() => {
	if (document.visibilityState === "visible") void catchUp();
}, 60_000);
// Asks the browser not to clear what is saved when the phone runs out of space.
void navigator.storage?.persist?.().catch(() => {});

if (import.meta.env.PROD) keepUpToDate(store);

const root = document.getElementById("root");
if (root)
	createRoot(root).render(
		<StrictMode>
			<App />
		</StrictMode>,
	);
