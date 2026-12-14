import { expect, test, type Locator } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/** A rule's target, picked the way a person would: typed loosely, then chosen. */
async function chooseTarget(form: Locator, name: string) {
	const field = form.getByRole('combobox').first();
	await field.click();
	await field.fill(name.slice(0, 3));
	await form.getByRole('option', { name }).click();
}

/**
 * Reminders said once for many blocks, from the reminders page.
 *
 * A category is given a reminder three days ahead — longer than the old
 * one-day ceiling — it shows as a chip under the category's name, and it goes
 * again from its ×. At a phone's width and a desktop's.
 */
for (const width of [390, 1280]) {
	test(`a category's reminder is added and removed (${width}px)`, async ({ page }) => {
		test.setTimeout(150_000);
		await page.setViewportSize({ width, height: 900 });
		await register(page, testEmail(`rules-${width}`));
		await visit(page, '/reminders');

		const add = page.getByTestId('add-rule-category');
		await add.scrollIntoViewIfNeeded();
		await chooseTarget(add, 'health');
		await add.getByRole('spinbutton').fill('3');
		await add.getByRole('combobox', { name: 'How long before' }).selectOption('days');
		await add.getByRole('button', { name: 'Add this reminder' }).click();

		const row = page.locator('[data-rule-target="health"]');
		await expect(row).toContainText('3 days');
		const box = (await row.boundingBox())!;
		expect(box.x + box.width).toBeLessThanOrEqual(width);

		const remove = row.getByRole('button', { name: /Remove the 3 days reminder for health/ });
		await page.waitForTimeout(500);
		await remove.click();
		await expect(row).toHaveCount(0);
	});
}

test('a block keeps more than one reminder of its own', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('rules-block'));
	await visit(page, '/calendar/calendar?view=week');

	await page.getByRole('button', { name: 'New task block' }).click();
	const dialog = page.getByRole('dialog', { name: 'New task block' });
	await dialog.locator('#activity-text').click();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	const more = dialog.getByTestId('more-leads');
	await more.getByRole('spinbutton').fill('1');
	await more.getByRole('combobox').selectOption('days');
	await more.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(more).toContainText('A day');
	await dialog.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(dialog).toBeHidden();
});

/**
 * What the lead box shows is what the next one saves.
 *
 * Adding a rule resets its form, and the browser put the number and the unit
 * back to their defaults while the box went on holding the unit typed before
 * — so the screen said minutes and the next rule was saved in hours: a
 * 270-minute reminder came back as 270 hours.
 */
test('the lead box saves what it shows, rule after rule', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('rules-reset'));
	await visit(page, '/reminders');

	const add = page.getByTestId('add-rule-category');
	await add.scrollIntoViewIfNeeded();
	const unit = add.getByRole('combobox', { name: 'How long before' });

	await chooseTarget(add, 'health');
	await add.getByRole('spinbutton').fill('270');
	await unit.selectOption('minutes');
	await add.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(page.locator('[data-rule-target="health"]')).toContainText('4 h 30 min');

	// The unit on screen now, whatever it is, is the unit the next one is saved in.
	const shown = await unit.inputValue();
	await chooseTarget(add, 'work');
	await add.getByRole('spinbutton').fill('2');
	await add.getByRole('button', { name: 'Add this reminder' }).click();
	const expected = { minutes: '2 min', hours: '2 h', days: '2 days' }[shown];
	await expect(page.locator('[data-rule-target="work"]')).toContainText(expected!);
});

test('a lead can be a fraction of an hour, and a long one reads in days', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('rules-fraction'));
	await visit(page, '/reminders');

	const add = page.getByTestId('add-rule-category');
	await add.scrollIntoViewIfNeeded();
	const unit = add.getByRole('combobox', { name: 'How long before' });

	await chooseTarget(add, 'health');
	await add.getByRole('spinbutton').fill('4.5');
	await unit.selectOption('hours');
	await add.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(page.locator('[data-rule-target="health"]')).toContainText('4 h 30 min');

	await chooseTarget(add, 'work');
	await add.getByRole('spinbutton').fill('270');
	await unit.selectOption('hours');
	await add.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(page.locator('[data-rule-target="work"]')).toContainText('11 d 6 h');
});

test('a rule is for something picked loosely, and the pick clears once it is added', async ({
	page
}) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('rules-fuzzy'));
	await visit(page, '/reminders');

	const add = page.getByTestId('add-rule-category');
	await add.scrollIntoViewIfNeeded();
	const field = add.getByRole('combobox', { name: 'Reminders for categories' });

	// Everything first, then narrowed loosely: "hl" is not a substring of health.
	const listed = add.getByRole('listbox').getByRole('option');
	await field.click();
	expect(await listed.count()).toBeGreaterThanOrEqual(3);
	// Every option is on top, not cut off by the section the field sits in.
	const covered = await listed.evaluateAll((options) =>
		options
			.filter((option) => {
				const r = option.getBoundingClientRect();
				return !option.contains(document.elementFromPoint(r.left + 8, r.top + r.height / 2));
			})
			.map((option) => option.textContent?.trim())
	);
	expect(covered).toEqual([]);
	await field.fill('hl');
	await expect(listed.first()).toHaveText('health');
	await page.keyboard.press('Enter');
	await expect(field).toHaveValue('health');

	await add.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(page.locator('[data-rule-target="health"]')).toBeVisible();
	// Cleared, on screen and in what it would send.
	await expect(field).toHaveValue('');
	await expect(add.locator('input[type=hidden][name=targetId]')).toHaveValue('');

	// Nothing to make here: a name no category has finds nothing.
	await field.click();
	await field.fill('zzzz');
	await expect(add.getByText('Nothing matches', { exact: true })).toBeVisible();
});

/**
 * A block's reminders are the chips themselves.
 *
 * The form used to be a box, a unit, a chip row writing into the box, an
 * "Also:" line with a second box and a sentence explaining all of it. A
 * pressed chip rings now, pressing it again takes it away, and a typed lead
 * joins the row as a chip of its own. The heading is a group's legend, so
 * pressing its words presses nothing.
 */
test('a pressed chip is a reminder, pressed again it is gone', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('rules-chips'));
	await visit(page, '/calendar/calendar?view=week');

	await page.getByRole('button', { name: 'New task block' }).click();
	const dialog = page.getByRole('dialog', { name: 'New task block' });
	const more = dialog.getByTestId('more-leads');
	const chip = (name: string) => more.getByRole('button', { name, exact: true });

	await chip('10 min').click();
	await chip('A day').click();
	await expect(chip('10 min')).toHaveAttribute('aria-pressed', 'true');
	await expect(chip('A day')).toHaveAttribute('aria-pressed', 'true');
	await expect(dialog.locator('input[name="remindLeadMinutes"]')).toHaveValue('10');
	await expect(dialog.locator('input[name="moreLeads"]')).toHaveValue('1440');

	await chip('10 min').click();
	await expect(chip('10 min')).toHaveAttribute('aria-pressed', 'false');
	await expect(dialog.locator('input[name="remindLeadMinutes"]')).toHaveValue('1440');
	await expect(dialog.locator('input[name="moreLeads"]')).toHaveCount(0);

	await more.getByRole('spinbutton').fill('45');
	await more.getByRole('combobox').selectOption('minutes');
	await more.getByRole('button', { name: 'Add this reminder' }).click();
	await expect(chip('45 min')).toHaveAttribute('aria-pressed', 'true');

	await dialog.getByText('Remind me', { exact: true }).click();
	await expect(more.locator('[aria-pressed="true"]')).toHaveCount(2);
});
