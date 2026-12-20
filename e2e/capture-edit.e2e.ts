import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * The receipt after a quick capture, and the way into what it wrote.
 *
 * Capture writes into a room you are not looking at — that is the whole point
 * of it — so "Added to your to-dos" left somebody to go and find the row again
 * to say anything more about it. On a phone, where most quick adds happen,
 * that is the difference between writing a line and writing the thing
 * properly. The receipt carries an Edit, the Edit is a link into the room with
 * the new row's id on it, and the room opens its own editor from that.
 */
test('the receipt offers Edit, and it opens the thing just written', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('capture-edit'));

	await visit(page, '/');
	// The keyboard's way in, rather than the press-and-hold wheel: this test is
	// about what the receipt does afterwards, and `capture.e2e` is where the
	// gesture itself is held to account.
	await page.keyboard.press('t');

	const dialog = page.getByRole('dialog');
	await expect(dialog).toBeVisible({ timeout: 30_000 });
	await dialog.locator('[name="heading"]').fill('ring the plumber');
	await dialog.getByRole('button', { name: /Save/ }).click();

	const edit = page.getByRole('button', { name: 'Edit', exact: true });
	await expect(edit).toBeVisible({ timeout: 30_000 });
	await edit.click();

	// The room, with that task's own editor open on it.
	await page.waitForURL(/\/calendar\/todo/);
	await expect(page.locator('#todo-form [name="heading"]')).toHaveValue('ring the plumber', {
		timeout: 30_000
	});

	/*
	 * And the address stops asking once it has been answered. Left in, coming
	 * back to the room later — from the wheel, from the back button — would
	 * open the editor again over whatever somebody was reading.
	 */
	expect(new URL(page.url()).searchParams.get('edit')).toBeNull();
});

test('the quick sheet says where the task would land, once the rest is unfolded', async ({
	page
}) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('capture-place'));

	await visit(page, '/');
	await page.keyboard.press('t');
	await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });

	/*
	 * A sheet that asks for three numbers and says nothing about what they do
	 * is asking for three numbers. It is the same claim the full editor makes
	 * at its foot, and it is behind the fold because the sheet's whole point is
	 * that one line is enough.
	 */
	const place = page.getByText(/in line/);
	await expect(place).toHaveCount(1);

	await page
		.getByText(/Category, notebook/)
		.first()
		.click();
	await expect(place).toBeVisible({ timeout: 10_000 });
});

test('quick capture can put a task block on the plan', async ({ page }) => {
	test.setTimeout(180_000);
	const tomorrow = new Date();
	tomorrow.setDate(tomorrow.getDate() + 1);
	const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
	await page.setViewportSize({ width: 390, height: 844 });
	await register(page, testEmail('capture-block'));
	await visit(page, '/');
	await page.keyboard.press('t');

	const dialog = page.getByRole('dialog', { name: 'New task' });
	await dialog.locator('[name="heading"]').fill('Plan the garden');

	/*
	 * The day, the hour and the length are in the fold with everything else,
	 * so the sheet asks nothing before Save. There is no box to tick: an hour
	 * and a length are what make it a block, and the line under them says which
	 * of the three it will be as they are filled in.
	 */
	const fold = dialog.getByText(/Category, notebook/);
	await expect(fold).toHaveCount(1);
	const start = dialog.locator('[name="scheduledTime"]');
	const length = dialog.locator('[name="durationMinutes"]');
	const becomes = dialog.getByTestId('todo-becomes');
	await expect(start).toBeHidden();
	await fold.click();
	await expect(start).toBeVisible();
	expect((await start.boundingBox())!.y).toBeGreaterThan((await fold.boundingBox())!.y);
	await expect(length).toBeDisabled();
	// Layout offsets, not boxes on screen: the sheet scrolls to a field and
	// rises into place under a transform, and neither is the layout moving.
	const top = (el: HTMLElement | SVGElement) => {
		let y = 0;
		for (let at: HTMLElement | null = el as HTMLElement; at; at = at.offsetParent as HTMLElement)
			y += at.offsetTop;
		return y;
	};
	// Measured against the category field below the line, which is what would move.
	const below = dialog.locator('[name="categoryId"]');
	const gap = async () => (await below.evaluate(top)) - (await becomes.evaluate(top));

	// An hour alone: still a task, and the day it is on is filled in.
	await start.fill('10:30');
	await start.dispatchEvent('change');
	await expect(becomes).toContainText('still a task');
	await expect(dialog.locator('[name="scheduledDate"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
	const under = await gap();

	// And a length: a block. The line changed and nothing under it moved.
	await length.fill('45');
	await expect(becomes).toContainText('a block on the calendar');
	expect(Math.abs((await gap()) - under)).toBeLessThan(1);

	await dialog.locator('[name="scheduledDate"]').fill(date);
	// Its category is in the same fold, already open.
	const category = dialog.locator('[name="categoryId"]');
	await expect.poll(() => category.locator('option').count()).toBeGreaterThan(1);
	await category.selectOption({ index: 1 });
	const categoryId = await category.inputValue();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toBeHidden();

	await page.getByRole('button', { name: 'Calendar', exact: true }).click();
	await expect(page).toHaveURL(new RegExp(`/calendar/calendar\\?from=${date}`));
	await expect(page.getByText('Plan the garden').first()).toBeVisible();
	await page.getByText('Plan the garden', { exact: true }).first().click();
	const block = page.getByRole('dialog');
	await expect(block.locator('[name="startTime"]')).toHaveValue('10:30');
	await expect(block.locator('[name="durationMinutes"]')).toHaveValue('45');
	await page.keyboard.press('Escape');

	const origin = new URL(page.url()).origin;
	const rejected = await page.request.post('/calendar/todo?/create', {
		headers: { Origin: origin, 'x-sveltekit-action': 'true' },
		form: {
			heading: 'Rejected block',
			scheduledDate: date,
			scheduledTime: 'invalid',
			durationMinutes: '30',
			categoryId
		}
	});
	expect(await rejected.text()).toContain('failure');
	await visit(page, '/calendar/todo');
	await expect(page.getByText('Rejected block')).toHaveCount(0);
});
