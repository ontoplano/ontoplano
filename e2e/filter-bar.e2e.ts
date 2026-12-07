import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { COLOUR_TOOLS } from './helpers/colour';
import { visit } from './helpers/visit';

/**
 * The filters are out where there is room, and never narrow anything quietly.
 *
 * On a desktop they are simply on the strip: filtering is narrow, look,
 * adjust, and a press between somebody and a control they can see room for is
 * a press in the middle of that loop. On a phone four controls do not fit
 * across 390px, so they are a sheet — and the risk of any press is that a
 * filter somebody cannot see is a filter they forget is on. That is what this
 * checks at both widths; the layout is the easy half.
 */
test('the filters are out on a wide screen, and clear in one press', async ({ page }) => {
	test.setTimeout(240_000);
	await register(page, testEmail('filter-bar'));
	await visit(page, '/calendar/todo');

	for (const [title, tags] of [
		['ring the plumber', 'home'],
		['post the parcel', 'errands']
	] as const) {
		await page
			.getByRole('button', { name: /New task/ })
			.first()
			.click();
		const form = page.getByRole('dialog');
		await form.locator('[name="heading"]').first().fill(title);
		await form.locator('input[role="combobox"]').first().fill(tags);
		await form.locator('input[role="combobox"]').first().press('Space');
		await page.getByRole('button', { name: 'Create task' }).click();
		await expect(page.getByText(title).first()).toBeVisible({ timeout: 30_000 });
	}

	// No press to reach them, and no button offering one.
	await expect(page.locator('#tasks-filters')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Filter by tag' }).first()).toBeVisible();
	await expect(page.locator('.filter-toggle')).toHaveCount(0);

	/*
	 * Out on the strip is not the same as *visible* as a control.
	 *
	 * The strip took the fill, the shadow and the edge off its buttons, and
	 * the filters became four phrases under the search box — "Completed (58)",
	 * "Archived (1)", "Every notebook", "Tags" read as a caption, and nothing
	 * said any of them was pressable until a pointer crossed one. The answer
	 * was "where are the filters?" over a strip with four of them on it. Then
	 * the thin edge was its own complaint, so the shape may come from either:
	 * an edge, or a face that stands off what is behind it.
	 */
	const edges = await page.locator('#tasks-filters .btn').evaluateAll((nodes, tools) => {
		const { toRGBA, groundOf } = new Function(tools)() as {
			toRGBA: (css: string) => number[];
			groundOf: (el: Element) => number[];
		};
		return nodes.map((node) => {
			const edge = toRGBA(getComputedStyle(node).borderTopColor);
			const ground = groundOf(node.parentElement!);
			const face = groundOf(node);
			const apart = (a: number[]) => Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - ground[i])));
			return {
				said: (node.textContent ?? '').trim().slice(0, 24),
				apart: Math.max(edge[3] > 0 ? apart(edge) : 0, apart(face))
			};
		});
	}, COLOUR_TOOLS);
	expect(edges.length).toBeGreaterThan(0);
	for (const edge of edges) {
		expect(
			edge.apart,
			`${edge.said}: neither its edge nor its face stands off the ground`
		).toBeGreaterThan(8);
	}

	// Narrow by a label.
	await page.getByRole('button', { name: 'Filter by tag' }).first().click();
	await page.locator('#todo-tags-panel [data-side="include"] input').click();
	await page.getByRole('option', { name: 'home', exact: true }).click();
	// Wait for the filter to land before closing. Otherwise its navigation
	// can finish after the history pop and accidentally hide a lost filter.
	await expect(page).toHaveURL(/tag=home/);
	await page.keyboard.press('Escape');
	await expect(page.getByText('post the parcel')).toBeHidden();

	// The way back stands against the last filter, not across the row from it.
	const lastFilter = (await page.locator('#tasks-filters > *').last().boundingBox())!;
	const clear = (await page.getByRole('button', { name: 'Clear' }).boundingBox())!;
	expect(clear.x - (lastFilter.x + lastFilter.width)).toBeLessThanOrEqual(16);

	// One press back to everything.
	await page.getByRole('button', { name: 'Clear' }).click();
	await expect(page.getByText('post the parcel')).toBeVisible();
});

test('on a phone they are a sheet, and the button says one is on', async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('filter-sheet'));
	await visit(page, '/calendar/todo');

	await page
		.getByRole('button', { name: /New task/ })
		.first()
		.click();
	const form = page.getByRole('dialog');
	await form.locator('[name="heading"]').first().fill('ring the plumber');
	await form.locator('input[role="combobox"]').first().fill('home');
	await form.locator('input[role="combobox"]').first().press('Space');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('ring the plumber').first()).toBeVisible({ timeout: 30_000 });

	// The controls are not on the strip: that is the whole point of the width.
	const sheet = page.locator('.filter-toggle');
	// Two lines and never a third: the search box with Filters after it on
	// the first; under it the order at the left edge with the verb after it —
	// not every tab has a verb, so the order is what stands still.
	const search = (await page.getByRole('searchbox', { name: 'Search these tasks' }).boundingBox())!;
	const order = (await page.getByRole('button', { name: 'Order tasks by' }).boundingBox())!;
	const verb = (await page.locator('.filter-tail > .filter-verb').boundingBox())!;
	const filters = (await sheet.boundingBox())!;
	const strip = (await page.locator('.filter-strip').first().boundingBox())!;
	const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
	expect(order.y).toBeGreaterThan(search.y + search.height);
	expect(Math.abs(middle(search) - middle(filters))).toBeLessThan(4);
	expect(filters.x).toBeGreaterThan(search.x + search.width);
	expect(filters.x + filters.width).toBeLessThanOrEqual(strip.x + strip.width + 1);
	expect(Math.abs(order.x - search.x)).toBeLessThan(2);
	expect(verb.x).toBeGreaterThan(order.x + order.width);
	expect(strip.y + strip.height).toBeLessThanOrEqual(order.y + order.height + 2);
	// And the direction is its own button beside the order, not lost in its menu.
	await expect(
		page.getByRole('button', { name: /— press for (ascending|descending)/i })
	).toBeVisible();
	await expect(sheet).toHaveCount(1);
	await expect(sheet).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('button', { name: 'Filter by tag' })).toBeHidden();

	await sheet.click();
	await expect(page.getByRole('button', { name: 'Filter by tag' }).first()).toBeVisible();

	// Narrow, and close it: the button carries that something is on, so a
	// filter behind a press is never a list that has quietly lost rows.
	await page.getByRole('button', { name: 'Filter by tag' }).first().click();
	await page.locator('#todo-tags-panel [data-side="include"] input').click();
	await page.getByRole('option', { name: 'home', exact: true }).click();
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Done' }).click();

	await expect(sheet).toHaveAttribute('aria-pressed', 'true');
});
