import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * A closed note in the list says what it is about, not only what it is called.
 *
 * The start of what it says sits under the title, on the line the date used to
 * have; the date moves up beside the title with its weekday; and the first
 * picture in it stands at the left, opening the note when pressed. None of it
 * makes the row taller than a row with a title and a date was.
 */
async function notebookWithNotes(page: Page) {
	const origin = new URL(page.url()).origin;
	const headers = { Origin: origin, 'x-sveltekit-action': 'true' };
	await page.request.post('/notebooks?/create', { headers, form: { heading: 'Reading' } });
	await visit(page, '/notebooks');
	// The shelf links as `?notebook=N` beside the panel, and as `/notebooks/N` on a phone.
	const href = await page
		.locator('a[href*="notebook="], a[href^="/notebooks/"]')
		.filter({ hasText: 'Reading' })
		.first()
		.getAttribute('href');
	const url = new URL(href ?? '', origin);
	const notebookId = url.searchParams.get('notebook') ?? url.pathname.split('/').pop()!;

	const upload = await page.request.post('/media', {
		headers: { Origin: origin },
		multipart: {
			file: {
				name: 'cover.png',
				mimeType: 'image/png',
				buffer: readFileSync('static/icons/apple-touch-icon-dev.png')
			}
		}
	});
	const { id } = await upload.json();
	for (const [heading, content] of [
		['Plain', 'Only words in this one, and plenty of them to read.'],
		['Pictured', `The cover, which I liked.\n\n![cover](/media/${id})`]
	])
		await page.request.post('/notebooks?/addEntry', {
			headers,
			form: { heading, content, notebookId }
		});
	// The notebook's own page: on a phone, `?notebook=` shows only the shelf.
	await visit(page, `/notebooks/${notebookId}`);
}

for (const width of [390, 1280]) {
	test(`a closed note shows its start, its weekday and its picture (${width}px)`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 900 });
		await register(page, testEmail(`note-rows-${width}`));
		await notebookWithNotes(page);

		const plain = page.locator('article', { hasText: 'Plain' });
		const pictured = page.locator('article', { hasText: 'Pictured' });

		await expect(plain.locator('[data-note-preview]')).toHaveText(
			'Only words in this one, and plenty of them to read.'
		);
		// The date stands beside the title, weekday first, on one line with it.
		const title = (await plain.locator('[data-note-title]').boundingBox())!;
		// The short date on a phone, the full one wider; whichever is drawn.
		const date = plain
			.getByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun),/)
			.and(page.locator(':visible'))
			.first();
		await expect(date).toBeVisible();
		const dateBox = (await date.boundingBox())!;
		expect(dateBox.x).toBeGreaterThan(title.x + title.width - 1);
		expect(Math.abs(dateBox.y - title.y)).toBeLessThan(8);

		// The picture is beside the words, not in them, until the note is opened.
		const thumb = pictured.locator('.note-thumb img');
		await expect(thumb).toBeVisible();
		await expect(pictured.locator('.md img')).toHaveCount(0);
		await pictured.locator('.note-thumb button').click();
		await expect(pictured.locator('.md img')).toBeVisible();
		await expect(pictured.locator('[data-note-preview]')).toHaveCount(0);
	});
}
