/**
 * Keeps the size of the part of the screen that the keyboard leaves free in the styles. The iPhone
 * lays its keyboard over the page without making the page smaller, and only tells it here.
 */
export function followKeyboard() {
	const view = window.visualViewport;
	if (!view) return;
	const { style, dataset } = document.documentElement;
	function look() {
		// Zoomed in with two fingers: the free part says nothing about the keyboard then.
		if (!view || view.scale > 1.05) return;
		const covered = Math.max(0, window.innerHeight - view.height - view.offsetTop);
		style.setProperty("--free-top", `${view.offsetTop}px`);
		style.setProperty("--free-height", `${view.height}px`);
		style.setProperty("--keyboard", `${covered}px`);
		if (window.innerHeight - view.height > 120) dataset.keyboard = "";
		else delete dataset.keyboard;
	}
	view.addEventListener("resize", look);
	view.addEventListener("scroll", look);
	look();
}
