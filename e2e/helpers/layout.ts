import type { Page } from '@playwright/test';

/**
 * The width the page actually has, which is not always the window's.
 *
 * `html` reserves a scrollbar gutter so a route with a scrollbar and one
 * without do not shift the page sideways between them. Where the browser
 * draws classic scrollbars — a headless Linux Chromium does, a phone does not
 * — that gutter comes off the initial containing block, so an overlay pinned
 * to `inset: 0` is fifteen pixels narrower than the window, and narrower than
 * `clientWidth` too, which counts the gutter as page. Measured rather than
 * derived: a `fixed; inset: 0` probe is the thing being asserted about.
 */
export async function layoutWidth(page: Page): Promise<number> {
	return (await layoutBox(page)).width;
}

/** The same, both ways: what a `fixed; inset: 0` sheet covers. */
export async function layoutBox(page: Page): Promise<{ width: number; height: number }> {
	return page.evaluate(() => {
		const probe = document.createElement('div');
		probe.style.cssText = 'position:fixed;inset:0;pointer-events:none;visibility:hidden';
		document.body.append(probe);
		const { width, height } = probe.getBoundingClientRect();
		probe.remove();
		return { width, height };
	});
}
