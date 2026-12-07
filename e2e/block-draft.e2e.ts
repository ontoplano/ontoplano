import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * A new block half written survives an accidental close.
 *
 * Escape used to throw it away, so the next press on the grid opened a blank
 * form over the one that had been filled in. Cancel still lets it go: that is
 * somebody saying they are finished with it.
 */
test('a new block comes back as it was left, until Cancel', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('block-draft'));
	await visit(page, '/calendar/calendar?view=week');

	const open = () => page.getByRole('button', { name: 'New task block' }).click();
	const dialog = page.getByRole('dialog', { name: 'New task block' });
	const activity = dialog.locator('#activity-text');
	const notes = dialog.locator('textarea[name="label"]');

	await open();
	await activity.fill('Juggling practice');
	await notes.fill('three balls, then four');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();

	await open();
	await expect(activity).toHaveValue('Juggling practice');
	await expect(notes).toHaveValue('three balls, then four');

	await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(dialog).toBeHidden();
	await open();
	await expect(notes).toHaveValue('');
});
