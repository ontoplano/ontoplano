import { expect, test, type Page } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * Every colour well opens the account's palette before the browser's picker.
 *
 * The complaint was the browser's own picker: a colour tried and changed was
 * gone. So what is asserted is the round trip a person makes — pick one, see
 * it come back as a recent colour on another well, name it, find it named
 * after a reload, remove it — at a phone's width and a desktop's.
 */

/** As the browser's picker would answer: the value, then `change`. */
async function custom(page: Page, color: string) {
	await page
		.getByTestId('palette')
		.locator('input[type="color"]')
		.evaluate((input: HTMLInputElement, c) => {
			input.value = c;
			input.dispatchEvent(new Event('change', { bubbles: true }));
		}, color);
}

for (const width of [390, 1400]) {
	test(`a picked colour can be gone back to, at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 900 });
		await register(page, testEmail(`palette-${width}`));
		await visit(page, '/settings/preferences');

		const goals = page.getByLabel('The colour for Goals');
		await goals.scrollIntoViewIfNeeded();
		await goals.click();
		const palette = page.getByTestId('palette');
		await expect(palette).toBeVisible();
		await expect(palette.getByText('Colours you pick show up here.')).toBeVisible();

		await custom(page, '#336699');
		await expect(palette).toBeHidden();
		await expect(goals).toHaveValue('#336699');

		// Another well offers it back.
		const media = page.getByLabel('The colour for Media');
		await media.click();
		await palette.getByRole('button', { name: '#336699' }).click();
		await expect(media).toHaveValue('#336699');

		// Named, it survives a reload and sits on its own shelf.
		await media.click();
		await palette.getByPlaceholder('Name it to keep it').fill('Sea');
		await palette.getByRole('button', { name: 'Keep this colour' }).click();
		await expect(palette.getByText('Sea')).toBeVisible();
		await expect(palette.getByRole('button', { name: '#336699' })).toHaveCount(0);

		await visit(page, '/settings/preferences');
		await page.getByLabel('The colour for Finance').click();
		await expect(palette.getByText('Sea')).toBeVisible();
		const box = await palette.boundingBox();
		expect(box!.x).toBeGreaterThanOrEqual(0);
		expect(box!.x + box!.width).toBeLessThanOrEqual(width);

		// Removing it takes two presses, the second one armed.
		await palette.getByRole('button', { name: 'Remove Sea' }).click();
		await page.waitForTimeout(500);
		await palette.getByRole('button', { name: 'Remove', exact: true }).click();
		await expect(palette.getByText('Sea')).toHaveCount(0);
	});
}
