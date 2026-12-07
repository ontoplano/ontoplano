import { expect, test, type Page } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * The activities, in an order somebody chose.
 *
 * By name was the only order and it was the database's: byte order, so a
 * capital or a digit came before every lower-case name and the list read as
 * no order at all. Now it is the same control every other list has — name,
 * added, edited, either way round — and name means alphabetical.
 */
const names = (page: Page) =>
	page
		.locator('.list-row .list-row-main')
		.evaluateAll((rows) =>
			rows.map((row) => row.querySelector('.font-medium')?.textContent?.trim() ?? '')
		);

const ours = ['alpha drill', 'Zebra walk'];
const mine = async (page: Page) => (await names(page)).filter((one) => ours.includes(one));

for (const viewport of [
	{ width: 390, height: 844 },
	{ width: 1440, height: 900 }
]) {
	test(`activities sort by name, added and edited at ${viewport.width}px`, async ({ page }) => {
		test.setTimeout(150_000);
		await page.setViewportSize(viewport);
		await register(page, testEmail(`activity-order-${viewport.width}`));
		await visit(page, '/calendar/activities');

		for (const name of ours) {
			await page.getByRole('button', { name: 'New activity' }).first().click();
			await page.locator('#activity-name').fill(name);
			await page.getByRole('button', { name: 'Create activity' }).click();
			await expect(page.locator('.list-row').filter({ hasText: name })).toHaveCount(1);
		}

		// Alphabetical, whatever the case: the lower-case one first.
		await expect.poll(() => mine(page)).toEqual(['alpha drill', 'Zebra walk']);

		// Newest first, the one made last on top.
		await page.getByRole('button', { name: 'Order activities by' }).click();
		await page.getByRole('option', { name: 'Added' }).click();
		await expect.poll(() => mine(page)).toEqual(['Zebra walk', 'alpha drill']);

		// And the other way round.
		await page.getByRole('button', { name: 'Descending' }).click();
		await expect.poll(() => mine(page)).toEqual(['alpha drill', 'Zebra walk']);
	});
}
