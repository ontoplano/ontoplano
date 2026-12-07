import { expect, test } from '@playwright/test';
import { openNoteFilters } from './helpers/filters';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * A notebook's Tasks tab is the to-do room looking at one subject.
 *
 * It used to be a read-only list: you could see that four things about the
 * kitchen were waiting and could not tick one off without going somewhere
 * else. And a note, like a task, can now be put away — hidden rather than
 * deleted, since a notebook kept for a year holds writing that has stopped
 * being current and is still not something to throw out.
 */
async function makeNotebook(page: import('@playwright/test').Page, title: string) {
	const origin = new URL(page.url()).origin;
	await page.request.post('/notebooks?/create', {
		headers: { Origin: origin, 'x-sveltekit-action': 'true' },
		form: { heading: title }
	});
}

test('a notebook’s tasks are operated on where they are', async ({ page }) => {
	test.setTimeout(120_000);
	await register(page, testEmail('nb-tasks'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: /^Tasks \d/ }).click();

	// Written here, so it lands in this notebook without being asked. The
	// notebook draws its own New button, and it says what the tab is about.
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('measure the wall');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();

	// The whole verb set, on the row: away and back.
	// The row leaves on the press; the filter is pressed once the server has it.
	const archived = page.waitForResponse((r) => r.request().method() === 'POST');
	await page.getByRole('button', { name: 'Put it away' }).first().click();
	await expect(page.getByText('measure the wall')).toHaveCount(0);
	await archived;
	await page.getByRole('button', { name: /^Archived/ }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();
	await page.getByRole('button', { name: 'Take it back out' }).first().click();

	// And ticked off, which the tab count says out loud.
	await page.getByRole('button', { name: 'Mark complete' }).first().click();
	await expect(page.getByRole('button', { name: 'Tasks 1' })).toBeVisible();
});

test('a note can be put away and taken back out', async ({ page }) => {
	test.setTimeout(120_000);
	await register(page, testEmail('nb-notes'));
	await makeNotebook(page, 'Lisbon');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: 'New note', exact: true }).click();
	await page.locator('form[action="?/addEntry"] [name="heading"]').fill('Restaurants');
	await page.locator('form[action="?/addEntry"] textarea[name="content"]').fill('where to eat');
	await page.getByRole('button', { name: 'Add note' }).click();
	await expect(page.getByText('Restaurants').first()).toBeVisible();

	const archived = page.waitForResponse((r) => r.request().method() === 'POST');
	await page.getByRole('button', { name: 'Put it away' }).first().click();
	await expect(page.getByText('Restaurants')).toHaveCount(0);
	await archived;

	// Hidden, not gone: the strip says how many, and they come back unchanged.
	// It folds now, the way the tasks tab's strip always has.
	await openNoteFilters(page);
	await page.getByRole('button', { name: /^Archived/ }).click();
	await expect(page.getByText('Restaurants').first()).toBeVisible();
	await page.getByRole('button', { name: 'Take it back out' }).first().click();
	await expect(page.getByText('Restaurants').first()).toBeVisible();
});

test('a new task in a notebook starts with the notebook’s category', async ({ page }) => {
	test.setTimeout(120_000);
	await register(page, testEmail('nb-category'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	const setCategory = async (label: string) => {
		await page.locator('.notebook-cover').first().hover();
		await page.getByRole('button', { name: 'Edit Kitchen' }).click();
		await page.locator('#notebook-form select[name="categoryId"]').selectOption({ label });
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.locator('#notebook-form')).toHaveCount(0);
	};
	const startsWith = async () => {
		await page.getByRole('button', { name: 'New task', exact: true }).click();
		const chosen = await page
			.locator('#todo-form select[name="categoryId"]')
			.evaluate((one: HTMLSelectElement) => one.options[one.selectedIndex].text);
		await page.keyboard.press('Escape');
		return chosen;
	};

	await setCategory('health');
	await page.getByRole('button', { name: /^Tasks \d/ }).click();
	expect(await startsWith()).toBe('health');

	// Cleared, a new task starts with none again.
	await setCategory('— none —');
	expect(await startsWith()).toBe('— none —');
});

test('typing TASK:# asks which task, and writes its number', async ({ page }) => {
	test.setTimeout(120_000);
	await register(page, testEmail('nb-ref-picker'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: /^Tasks \d/ }).click();
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('measure the wall');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();

	await page.getByRole('button', { name: /^Notes \d/ }).click();
	await page.getByRole('button', { name: 'New note', exact: true }).click();
	const box = page.locator('form[action="?/addEntry"] textarea[name="content"]');
	await box.click();
	await page.keyboard.type('see TASK:#');

	const picker = page.getByRole('dialog', { name: 'Point at a task' });
	await expect(picker).toBeVisible();
	await page.keyboard.type('wall');
	await page.keyboard.press('Enter');

	await expect(picker).toHaveCount(0);
	await expect(box).toHaveValue('see TASK:#1');
});

test('resting on a task reference shows the task, with nothing to press', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('nb-ref-peek'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: /^Tasks \d/ }).click();
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('measure the wall');
	await page.locator('#todo-form textarea[name="notes"]').fill('both sides, floor to ceiling');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();

	await page.getByRole('button', { name: /^Notes \d/ }).click();
	await page.getByRole('button', { name: 'New note', exact: true }).click();
	await page.locator('form[action="?/addEntry"] textarea[name="content"]').fill('see TASK:#1');
	await page.getByRole('button', { name: 'Add note' }).click();

	// Folded, a note is its first line; the reference is in the body.
	await page.getByRole('button', { name: 'see measure the wall' }).click();
	const ref = page.locator('article a.todo-ref').first();
	await expect(ref).toHaveText('measure the wall');
	await ref.hover();
	const card = page.getByRole('tooltip').filter({ hasText: 'measure the wall' });
	await expect(card).toBeVisible();
	await expect(card).toContainText('both sides, floor to ceiling');
	await expect(card.getByRole('button')).toHaveCount(0);
	await page.screenshot({ path: 'test-results/task-peek.png' });

	await page.mouse.move(5, 5);
	await expect(card).toBeHidden();
});

test('a task reference in a task’s own notes resolves and peeks in its dialog', async ({
	page
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('nb-ref-peek-dialog'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: /^Tasks \d/ }).click();
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('measure the wall');
	await page.locator('#todo-form textarea[name="notes"]').fill('both sides, floor to ceiling');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();

	// The next one points at it from its notes, before it is even saved.
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('buy the shelf');
	await page.locator('#todo-form textarea[name="notes"]').fill('after TASK:#1');
	await page.locator('#todo-form').getByRole('tab', { name: 'Preview', exact: true }).click();
	const ref = page.locator('#todo-form a.todo-ref').first();
	await expect(ref).toHaveText('measure the wall');
	await ref.hover();
	const card = page.getByRole('tooltip').filter({ hasText: 'measure the wall' });
	await expect(card).toBeVisible();
	await expect(card).toContainText('both sides, floor to ceiling');
});

/*
 * In the task room, a task's notes resolve against its own notebook, and a
 * press pins the card: it stays as the pointer leaves, offers the way into the
 * task, and goes on a press elsewhere.
 */
test('a task reference in the task room peeks, and a press pins the card', async ({ page }) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('room-ref-pin'));
	await makeNotebook(page, 'Kitchen');
	await visit(page, '/notebooks');

	await page.getByRole('button', { name: /^Tasks \d/ }).click();
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('measure the wall');
	await page.locator('#todo-form textarea[name="notes"]').fill('both sides, floor to ceiling');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('measure the wall').first()).toBeVisible();
	await page.getByRole('button', { name: 'New task', exact: true }).click();
	await page.locator('#todo-form [name="heading"]').fill('buy the shelf');
	await page.locator('#todo-form textarea[name="notes"]').fill('after TASK:#1');
	await page.getByRole('button', { name: 'Create task' }).click();
	await expect(page.getByText('buy the shelf').first()).toBeVisible();

	await visit(page, '/calendar/todo');
	const ref = page.locator('a.todo-ref', { hasText: 'measure the wall' }).first();
	await expect(ref).toBeVisible();

	await ref.click();
	const card = page.getByTestId('task-peek');
	await expect(card).toBeVisible();
	await expect(card).toContainText('both sides, floor to ceiling');
	await page.mouse.move(5, 5);
	await expect(card).toBeVisible();
	await expect(card.getByRole('link', { name: 'Open' })).toBeVisible();

	await page.mouse.click(640, 880);
	await expect(card).toBeHidden();
});
