import { expect, test, type Page } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * A task's when, from its own editor.
 *
 * A day, an hour and a length, side by side: an hour alone keeps it a task —
 * on the list with its hour on it, and on the calendar as an hour fading out,
 * because where it ends is the one thing nobody said. An hour and a length are
 * a block, which is what a drag on the calendar makes, so saving moves it off
 * the list and onto the plan. There used to be a box to tick for that.
 */
const row = (page: Page, title: string) =>
	page.locator('[data-todo-id]').filter({ has: page.getByText(title, { exact: true }) });

/**
 * Today where the browser is, which is where the account is.
 *
 * Asked of the page, not of Node: the machine running the suite may sit in
 * another zone, and from 21:00 in São Paulo it was already tomorrow for the
 * browser — the task went on a day the week being looked at did not show.
 */
function todayStamp(page: Page): Promise<string> {
	return page.evaluate(() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	});
}

for (const viewport of [
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 }
]) {
	test(`an hour keeps a task, a length makes it a block, at ${viewport.width}px`, async ({
		page
	}) => {
		test.setTimeout(180_000);
		await page.setViewportSize(viewport);
		await register(page, testEmail(`todo-time-${viewport.width}`));
		await visit(page, '/calendar/todo');

		const title = 'Ring the bank';
		await page.getByRole('button', { name: 'New task' }).first().click();
		await page.locator('[name="heading"]').first().fill(title);
		await page.getByRole('button', { name: 'Create task' }).click();
		await expect(row(page, title)).toHaveCount(1);

		// An hour, no length: still on the list, wearing its hour.
		await row(page, title).getByRole('button', { name: 'Edit', exact: true }).click();
		const form = page.locator('#todo-form');
		await form.locator('[name="scheduledDate"]').fill(await todayStamp(page));
		await form.locator('[name="scheduledTime"]').fill('10:00');
		await expect(form.getByTestId('todo-becomes')).toContainText('still a task');
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(row(page, title)).toContainText(/10:00|10:00\s?AM/);

		// On the calendar, an hour at ten that fades out.
		await visit(page, '/calendar/calendar?view=week');
		const drawn = page.locator('.og-event--task-timed').filter({ hasText: title });
		await expect(drawn).toHaveCount(1);
		const mask = await drawn.evaluate((el) => getComputedStyle(el).maskImage);
		expect(mask).toContain('linear-gradient');
		await page.screenshot({ path: test.info().outputPath(`timed-${viewport.width}.png`) });

		// And a length: a block, gone from the list.
		await visit(page, '/calendar/todo');
		await row(page, title).getByRole('button', { name: 'Edit', exact: true }).click();
		await expect(form.locator('[name="scheduledTime"]')).toHaveValue('10:00');
		await form.locator('[name="durationMinutes"]').fill('45');
		await expect(form.getByTestId('todo-becomes')).toContainText('a block on the calendar');
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(row(page, title)).toHaveCount(0);

		await visit(page, '/calendar/calendar?view=week');
		const block = page.locator('.og-event--exceptional').filter({ hasText: title });
		await expect(block).toHaveCount(1);
		await expect(page.locator('.og-event--task-timed').filter({ hasText: title })).toHaveCount(0);
	});
}
