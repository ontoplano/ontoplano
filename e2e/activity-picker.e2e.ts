import { expect, test, type Page } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * The activity field: one input, typed at.
 *
 * It was a list with "+ New activity…" at the bottom, which opened a second
 * field to type the name into. Now the typing is the answer: a name an
 * activity already has is that activity, found loosely — `lr` finds "learn
 * guitar" — and any other name is a new one, said by a pill in the field and
 * asked its category beside it.
 */
const field = (page: Page) => page.locator('#activity-text');
const optionsIn = (page: Page) => page.locator('#activityText-list [role="option"]');
const posted = (page: Page) => page.locator('input[type=hidden][name=activityId]');

/** The initials of a multi-word name: the query no substring match would find. */
const initials = (name: string) =>
	name
		.split(/\s+/)
		.map((word) => word[0])
		.join('');

async function openNewBlock(page: Page, who: string) {
	await register(page, testEmail(who));
	await visit(page, '/calendar/calendar?view=week');
	await page.getByRole('button', { name: 'New task block' }).click();
}

test('it shows everything first, then narrows loosely as you type', async ({ page }) => {
	test.setTimeout(150_000);
	await openNewBlock(page, 'picker');

	await field(page).click();
	const options = optionsIn(page);
	await expect(options.first()).toBeVisible();
	const all = (await options.allInnerTexts()).map((t) => t.trim());
	expect(all.length).toBeGreaterThan(2);

	const spread = all.find((t) => /\s/.test(t) && t.length > 4);
	expect(spread, `no multi-word activity among ${all.join(', ')}`).toBeTruthy();

	await page.keyboard.type(initials(spread!));
	await expect(options.filter({ hasText: spread! })).toHaveCount(1);
	await page.keyboard.press('Enter');

	await expect(field(page)).toHaveValue(spread!);
	await expect(posted(page)).not.toHaveValue('__new__');
	await expect(page.getByTestId('new-activity')).toHaveCount(0);
});

test('a name no activity has is a new one, and only that asks for a category', async ({ page }) => {
	test.setTimeout(150_000);
	await openNewBlock(page, 'picker-new');

	const category = page.locator('select[name="newActivityCategoryId"]');
	// Measured against the field, and both in one frame: two boundingBox()
	// calls straddle the dialog's scroll and read it as the select moving.
	const offset = () =>
		page.evaluate(() => {
			const top = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().y;
			return top('select[name="newActivityCategoryId"]') - top('#activity-text');
		});
	const before = await offset();

	await field(page).fill('Juggling practice');
	await expect(page.getByTestId('new-activity')).toBeVisible();
	await expect(posted(page)).toHaveValue('__new__');
	await expect(category).toBeEnabled();
	await expect(category).toBeVisible();
	// Drawn all along, so it appearing moved nothing. Polled: the dialog can
	// still be settling a frame after the select is enabled.
	await expect.poll(async () => Math.abs((await offset()) - before)).toBeLessThan(1);

	// The grid's preview of the block wears the name typed, not the notes.
	await page.locator('textarea[name="label"]').fill('some notes');
	await expect(page.locator('.og-event--preview').first()).toContainText('Juggling practice');

	// Typed again as an existing name, in any case, it is that one.
	await field(page).fill('');
	await field(page).click();
	const existing = (await optionsIn(page).first().innerText()).trim();
	await field(page).fill(existing.toUpperCase());
	await expect(page.getByTestId('new-activity')).toHaveCount(0);
	await expect(posted(page)).not.toHaveValue('__new__');
	await expect(category).toBeDisabled();
});

test('it works from the keyboard alone, and Escape lets go of the list only', async ({ page }) => {
	test.setTimeout(150_000);
	await openNewBlock(page, 'picker-keys');

	// Focus alone leaves the list shut — the form focuses this field as it
	// opens, and a list nobody asked for covers the fields under it. Down opens it.
	await field(page).focus();
	await expect(optionsIn(page)).toHaveCount(0);
	await page.keyboard.press('ArrowDown');
	await expect(optionsIn(page).first()).toBeVisible();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	const taken = await field(page).inputValue();
	expect(taken).not.toBe('');

	await field(page).click();
	await expect(optionsIn(page).first()).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(optionsIn(page)).toHaveCount(0);
	await expect(field(page)).toHaveValue(taken);
	await expect(
		page
			.getByRole('dialog', { name: 'New task block' })
			.getByRole('button', { name: 'Add', exact: true })
	).toBeVisible();
});
