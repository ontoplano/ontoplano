import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * The board reads a block's start time on the clock the account chose.
 *
 * It printed the stored `14:00` as-is, so somebody who had picked the 12-hour
 * clock in preferences still saw a 24-hour time on every card (GitHub #32).
 */
for (const [clock, shown] of [
	['12', /^2:00\sPM$/i],
	['24', /^14:00$/]
] as const) {
	test(`a card's start time follows the ${clock}-hour clock`, async ({ page }) => {
		await register(page, testEmail(`board-clock-${clock}`));
		await visit(page, '/calendar/board');
		const origin = new URL(page.url()).origin;

		const chosen = await page.request.post('/settings/preferences?/setClock', {
			headers: { origin },
			form: { clock }
		});
		expect(chosen.ok(), `the clock was set: ${chosen.status()}`).toBe(true);

		const options = await page.request.get('/api/capture-options');
		const categoryId = ((await options.json()) as { categories: { id: number }[] }).categories[0]
			?.id;
		const today = await page.evaluate(() => {
			const d = new Date();
			return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		});
		const created = await page.request.post('/calendar/calendar?/createExceptional', {
			headers: { origin },
			form: {
				date: today,
				startTime: '14:00',
				durationMinutes: '60',
				mode: 'category',
				categoryId: String(categoryId),
				label: 'an afternoon block'
			}
		});
		expect(created.ok(), `the block was created: ${created.status()}`).toBe(true);

		await visit(page, '/calendar/board');
		const card = page.getByRole('button', { name: 'Read an afternoon block' });
		await expect(card.locator('[data-card-time]')).toHaveText(shown);
	});
}
