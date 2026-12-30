/**
 * Some of these come from what research on journaling and therapy uses: good things and why they
 * happened, a worry and the next step, what was avoided, values, and an event told from outside.
 */
export const PROMPTS = [
	"What went well today, and why did it?",
	"What is worrying you, and what is the next small step?",
	"What did you avoid today? What would the first five minutes of it look like?",
	"What happened today, as a camera would have seen it? And what did you make of it?",
	"What are you proud of that nobody noticed?",
	"What mattered to you today, and did your time go there?",
	"Who made today better? What did they do?",
	"What would you tell a friend who had your day?",
	"What did you learn this week that you would like to remember?",
	"What do you keep putting off? What does that cost you?",
	"Describe one moment from today with all your senses.",
	"What are you looking forward to?",
	"What took more energy than it gave? What gave more than it took?",
	"What do you want to say to someone, but haven’t?",
	"What changed your mind lately?",
	"What does a good ordinary day look like for you?",
	"What is something small you want to do tomorrow, and when will you do it?",
	"What are you telling yourself about today? What speaks for it, and what against?",
	"When did you last laugh out loud?",
	"What would you do differently if you had today again?",
	"What have you outgrown?",
	"Which place felt good lately, and what did you do there?",
	"What are you grateful for that you usually take for granted?",
	"What do you hope to read here in a year?",
];

/** Another one than the last few. */
export function nextPrompt(seen: number[], random = Math.random): number {
	const recent = new Set(seen.slice(-Math.floor(PROMPTS.length / 2)));
	const left = PROMPTS.map((_, i) => i).filter((i) => !recent.has(i));
	return left[Math.floor(random() * left.length)] ?? 0;
}
