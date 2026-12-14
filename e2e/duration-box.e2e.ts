import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * A length is changed by pressing, not only by typing.
 *
 * The block form's duration was a bare number of minutes, which on a phone
 * meant the keyboard for every change. It has a quarter of an hour and an hour
 * either side of it now, and the five stand on one line as one control.
 */
for (const [name, size] of [
	['phone', { width: 390, height: 844 }],
	['desktop', { width: 1280, height: 900 }]
] as const) {
	test(`the block form's duration steps by 15 minutes and by the hour (${name})`, async ({
		page
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize(size);
		await register(page, testEmail(`duration-box-${name}`));
		await visit(page, '/calendar/calendar');
		await page.getByRole('button', { name: 'New task block' }).click();
		const form = page.getByRole('dialog').first();
		const minutes = form.locator('[name="durationMinutes"]');
		await minutes.fill('60');

		await form.getByRole('button', { name: '1 h longer' }).click();
		await expect(minutes).toHaveValue('120');
		await form.getByRole('button', { name: '15 min shorter' }).click();
		await expect(minutes).toHaveValue('105');
		await form.getByRole('button', { name: '15 min longer' }).click();
		await form.getByRole('button', { name: '1 h shorter' }).click();
		await expect(minutes).toHaveValue('60');

		// Never below the shortest block: the step stops at the floor.
		await form.getByRole('button', { name: '1 h shorter' }).click();
		await expect(minutes).toHaveValue('15');
		await expect(form.getByRole('button', { name: '15 min shorter' })).toBeDisabled();

		// Inside its column, and no taller than the number it stands round —
		// whether the steps stand abreast or in pairs.
		const { parts, column } = await form.locator('.duration-box').evaluate((box) => ({
			parts: [...box.children].map((el) => el.getBoundingClientRect().toJSON() as DOMRect),
			column: box.closest('label, fieldset')!.getBoundingClientRect().toJSON() as DOMRect
		}));
		expect(parts).toHaveLength(5);
		const number = parts[2];
		for (const part of parts) {
			expect(part.left).toBeGreaterThanOrEqual(column.left - 1);
			expect(part.right).toBeLessThanOrEqual(column.right + 1);
			expect(part.top).toBeGreaterThanOrEqual(number.top - 1);
			expect(part.bottom).toBeLessThanOrEqual(number.bottom + 1);
		}
		// Nothing in the dialog scrolls sideways because of it.
		const sideways = await form.evaluate((d) => {
			const scroller = [d, ...d.querySelectorAll('*')].find(
				(el) =>
					el.scrollWidth > el.clientWidth + 1 &&
					['auto', 'scroll'].includes(getComputedStyle(el).overflowX)
			);
			return scroller ? scroller.className : null;
		});
		expect(sideways).toBeNull();
	});
}
