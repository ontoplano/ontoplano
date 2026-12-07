import { expect, test, type Locator } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/** A rule's target, picked the way a person would: typed loosely, then chosen. */
async function chooseTarget(form: Locator, name: string) {
	await form.locator('select[name="targetId"]').selectOption({ label: name });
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
		await add.locator('select[name="targetId"]').selectOption({ label: 'health' });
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
