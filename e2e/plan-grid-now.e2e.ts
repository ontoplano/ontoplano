import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * The calendar's now line is drawn on the account's clock, not the browser's.
 *
 * The suite's browser reports UTC, which is what a Firefox resisting
 * fingerprinting reports too. For an account in São Paulo the line sat three
 * hours ahead of the blocks around it, at 17:45 on a wall clock reading 14:42.
 */
const NOW = new Date('2026-12-14T17:00:00Z'); // 14:00 in São Paulo
const TODAY = '2026-12-14';

test('the now line sits on the account clock in a browser on another zone', async ({ page }) => {
	test.setTimeout(120_000);
	await page.clock.setFixedTime(NOW);
	await register(page, testEmail('grid-now-zone'));
	await visit(page, '/calendar/calendar');
	const origin = new URL(page.url()).origin;

	const zoned = await page.request.post('/settings/preferences?/saveWeek', {
		headers: { origin },
		form: { firstDay: '1', generateDay: '6', timezone: 'America/Sao_Paulo' }
	});
	expect(zoned.ok(), `the zone was saved: ${zoned.status()}`).toBe(true);

	const options = await page.request.get('/api/capture-options');
	const categoryId = ((await options.json()) as { categories: { id: number }[] }).categories[0]?.id;
	const created = await page.request.post('/calendar/calendar?/createExceptional', {
		headers: { origin },
		form: {
			date: TODAY,
			startTime: '14:00',
			durationMinutes: '60',
			mode: 'category',
			categoryId: String(categoryId),
			label: 'at two'
		}
	});
	expect(created.ok(), `the block was created: ${created.status()}`).toBe(true);

	await visit(page, `/calendar/calendar?view=day&from=${TODAY}`);
	const block = page.locator('.ec-event', { hasText: 'at two' });
	await block.scrollIntoViewIfNeeded();
	await expect(block).toBeVisible();
	await expect(page.locator('.ec-now-indicator')).toBeAttached();

	// Both read in one frame, so a scroll between two calls cannot fake a gap.
	const gap = await page.evaluate(() => {
		const y = (s: string) => document.querySelector(s)!.getBoundingClientRect().y;
		const block = [...document.querySelectorAll('.ec-event')].find((e) =>
			e.textContent?.includes('at two')
		)!;
		return y('.ec-now-indicator') - block.getBoundingClientRect().y;
	});
	expect(Math.abs(gap)).toBeLessThan(4);
});
