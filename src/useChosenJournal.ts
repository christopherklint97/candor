import type { Journal } from "../shared/entry.ts";
import { useJournal } from "./here.ts";
import { useChoice } from "./settings.ts";

/** The journal that is looked at. Null for all of them together. */
export function useChosenJournal() {
	const { journals } = useJournal();
	const [id, choose] = useChoice<string>("candor:journal", null, "");
	const chosen = journals.length > 1 ? (journals.find((one) => one.id === id) ?? null) : null;
	return [chosen, (journal: Journal | null) => choose(journal?.id ?? "")] as const;
}
