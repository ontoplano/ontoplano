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
	 * Whether this is a block is the one decision the sheet has, so it stands
	 * outside the fold — and ticking it shows what it means and nothing else:
	 * a day, a time and a duration appear under it, and the fold stays as it
	 * was, so a person ticking it to see what it does sees exactly that.
	 */
	const fold = dialog.getByText(/Category, notebook/);
	await expect(fold).toHaveCount(1);
	const box = dialog.getByRole('checkbox', { name: /New task block/ });
	await box.check();
	await expect(fold).toHaveCount(1);
	await expect(dialog.locator('[name="startTime"]')).toBeVisible();
	// The time is above the fold, not inside it.
	const startTop = (await dialog.locator('[name="startTime"]').boundingBox())!.y;
	expect(startTop).toBeLessThan((await fold.boundingBox())!.y);
	// Its category is in the fold, which the rest of this test opens to choose one.
	await fold.click();

	/*
	 * And it opens on a day and a round hour rather than on two empty required
	 * fields — the browser's own time picker fills the minutes from the clock,
	 * so an empty field meant choosing six in the evening and getting 18:27.
	 */
	await expect(dialog.locator('[name="scheduledDate"]')).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
	await expect(dialog.locator('[name="startTime"]')).toHaveValue(/^\d{2}:00$/);

	await dialog.locator('[name="scheduledDate"]').fill(date);
	await dialog.locator('[name="startTime"]').fill('10:30');
	await dialog.locator('[name="durationMinutes"]').fill('45');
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
			asBlock: 'true',
			scheduledDate: date,
			startTime: 'invalid',
			categoryId
		}
	});
	expect(await rejected.text()).toContain('failure');
	await visit(page, '/calendar/todo');
	await expect(page.getByText('Rejected block')).toHaveCount(0);
});
