import { expect, test } from '@playwright/test';
import { register, testEmail } from './helpers/account';
import { visit } from './helpers/visit';

/**
 * Making a block with a finger.
 *
 * The grid's way of creating one is to drag a shape over empty space, and on a
 * touch screen that gesture belongs to the page — a finger dragging the grid is
 * scrolling it. So there was no way to add a block by touching the calendar at
 * all, while the hint underneath cheerfully said to drag.
 *
 * A press that stays still is the one gesture a scroll cannot be mistaken for.
 * These pin both halves: a hold opens the form on the spot held, and a swipe
 * does not.
 */
test.describe('with a finger', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	/*
	 * The view switch and its two buttons take the line between them.
	 *
	 * They sat at their own widths with the row's slack in the gaps, a third
	 * of the line empty under the thumb that was reaching for them.
	 */
	test('the view, More and Full screen fill their line', async ({ page }) => {
		await register(page, testEmail('plan-fill'));
		await visit(page, '/calendar/calendar');
		const view = (await page.getByRole('group', { name: 'How much to show' }).boundingBox())!;
		const more = (await page.getByRole('button', { name: 'More' }).boundingBox())!;
		const full = (await page.getByRole('button', { name: 'Full screen' }).boundingBox())!;
		// Squares, as tall as the switch.
		expect(Math.abs(more.width - more.height)).toBeLessThan(2);
		expect(Math.abs(more.height - view.height)).toBeLessThan(2);
		// Nothing but the row's own gap between them.
		expect(more.x - (view.x + view.width)).toBeLessThanOrEqual(12);
		expect(full.x - (more.x + more.width)).toBeLessThanOrEqual(12);
	});

	test('a tap opens a short new-activity sheet with save visible', async ({ page }) => {
		await register(page, testEmail('plan-tap'));
		await visit(page, '/calendar/calendar');
		await expect(page.getByRole('button', { name: 'More' })).toHaveAttribute(
			'aria-expanded',
			'false'
		);
		await expect(page.getByRole('button', { name: 'Schemes' })).toBeHidden();
		const fullscreen = page.getByRole('button', { name: 'Full screen' });
		await expect(fullscreen).toBeVisible();
		const fullscreenBefore = (await fullscreen.boundingBox())!;
		const more = page.getByRole('button', { name: 'More' });
		const before = (await more.boundingBox())!;
		await page.screenshot({ path: 'test-results/plan-phone-collapsed.png' });
		await more.click();
		await expect(page.getByRole('button', { name: 'Schemes' })).toBeVisible();
		const list = page.getByRole('button', { name: 'Show as a list' });
		await expect(list).toBeVisible();
		const listBox = (await list.boundingBox())!;
		const fullscreenAfter = (await fullscreen.boundingBox())!;
		expect(listBox.y).toBeGreaterThan(fullscreenAfter.y);
		expect(Math.abs(fullscreenAfter.x - fullscreenBefore.x)).toBeLessThan(1);
		const after = (await more.boundingBox())!;
		expect(Math.abs(after.x - before.x)).toBeLessThan(1);
		await more.click();
		await page.setViewportSize({ width: 630, height: 844 });
		const wideBefore = (await fullscreen.boundingBox())!;
		await more.click();
		const wideAfter = (await fullscreen.boundingBox())!;
		const wideList = (await list.boundingBox())!;
		expect(wideList.x).toBeLessThan(wideAfter.x);
		expect(Math.abs(wideAfter.x - wideBefore.x)).toBeLessThan(1);
		await more.click();
		await page.setViewportSize({ width: 390, height: 844 });

		const main = page.locator('.ec-main');
		await expect(main).toBeVisible();
		expect(await main.evaluate((el) => getComputedStyle(el).overflowY)).toBe('visible');
		const pageScroll = page.locator('.page-gutter');
		await pageScroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
		await expect.poll(() => pageScroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
		expect(await main.evaluate((el) => el.scrollTop)).toBe(0);
		await pageScroll.evaluate((el) => el.scrollTo({ top: 0 }));
		const body = page.locator('.ec-body').first();
		const box = (await body.boundingBox())!;
		const x = box.x + box.width / 2;
		const y = box.y + 60;
		await page.dispatchEvent('.ec-body', 'pointerdown', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: x,
			clientY: y
		});
		await page.dispatchEvent('.ec-body', 'pointerup', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: x,
			clientY: y
		});

		const dialog = page.getByRole('dialog', { name: 'New task block' });
		const phoneHeader = dialog.locator('header').first();
		await expect(dialog).toBeVisible();
		// Beside the title on a phone it is the category alone, and the name is
		// in the field below it.
		await expect(phoneHeader.locator('[data-block-heading]')).toHaveCount(0);
		await expect(dialog.locator('#activity-text')).toBeVisible();
		await expect(dialog.locator('#activity-text')).toBeFocused();
		const fieldBox = (await dialog.locator('#activity-text').boundingBox())!;
		const bodyBox = (await dialog.locator('.modal-content').boundingBox())!;
		expect(fieldBox.y).toBeGreaterThanOrEqual(bodyBox.y);
		expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height);
		// Whole, not the half sheet it used to be.
		await expect(dialog).not.toHaveClass(/minimized/);
		await expect(dialog.locator('[name="durationMinutes"]')).toHaveValue('60');
		// No bar along the bottom: back is the arrow, and Add is a + at the end
		// of the header, where the keyboard cannot cover it.
		await expect(dialog.locator('[data-modal-footer]')).toBeHidden();
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeHidden();
		const add = phoneHeader.getByRole('button', { name: 'Add', exact: true });
		await expect(add).toBeVisible();
		const headerBox = (await phoneHeader.boundingBox())!;
		const addBox = (await add.boundingBox())!;
		expect(headerBox.x + headerBox.width - addBox.x - addBox.width).toBeLessThan(30);
		// The name field has focus, so a keyboard is taking the bottom of the
		// screen and the sheet has all of what is above it.
		await expect(dialog).toHaveClass(/assumed-keyboard/);
		await expect
			.poll(() => dialog.locator('.panel').evaluate((el) => el.getBoundingClientRect().height))
			.toBeGreaterThan(844 * 0.9);
		// Where the keyboard is reported, and has been put away, it is still
		// the whole sheet: there is no half one any more.
		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', {
				configurable: true,
				value: window.innerHeight - 320
			});
			viewport.dispatchEvent(new Event('resize'));
			Object.defineProperty(viewport, 'height', { configurable: true, value: window.innerHeight });
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect(dialog).not.toHaveClass(/assumed-keyboard/);
		await page.screenshot({ path: 'test-results/plan-phone-sheet.png' });
		await expect
			.poll(() => dialog.locator('.panel').evaluate((el) => el.getBoundingClientRect().height))
			.toBeGreaterThan(844 * 0.9);
		await dialog.locator('#activity-text').fill('Garden planning');
		await expect(phoneHeader.locator('.category-mark')).toBeVisible();

		// Put down to its header, the grid behind it shows; what was typed stays.
		// The name's list of matches is still open; a press outside it closes it
		// and goes no further, as it does anywhere. Put it away first.
		await page.keyboard.press('Tab');
		await expect(dialog.locator('#activityText-list')).toBeHidden();
		await phoneHeader.getByRole('button', { name: 'Put it down' }).click();
		await expect(dialog).toHaveClass(/minimized/);
		await expect(dialog.locator('.modal-content')).toBeHidden();
		const down = (await dialog.locator('.panel').boundingBox())!;
		expect(down.height).toBeLessThan(120);
		expect(down.y + down.height).toBeGreaterThan(844 - 2);
		// The Add at the end of the header still saves from there.
		await expect(phoneHeader.getByRole('button', { name: 'Add', exact: true })).toBeVisible();
		// A press on the header brings it back, as it was.
		await phoneHeader.click({ position: { x: 100, y: 15 } });
		await expect(dialog).not.toHaveClass(/minimized/);
		await expect(dialog.locator('#activity-text')).toHaveValue('Garden planning');
		await dialog.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(dialog).toBeHidden();
		await expect(page.locator('.ec-event').filter({ hasText: 'Garden planning' })).toBeVisible();
	});

	/**
	 * The Android app on 15 and later, before its web view shrinks for the
	 * keyboard: the keys cover the page and nothing on it is told. The sheet
	 * opened short with its name focused, the keyboard covered all of it, and
	 * it would not scroll until the keyboard was put away.
	 */
	test('a keyboard nobody reports still leaves the whole form reachable', async ({ page }) => {
		await register(page, testEmail('plan-sheet-unreported'));
		await visit(page, '/calendar/calendar');
		await page.getByRole('button', { name: 'New task block' }).click();
		const dialog = page.getByRole('dialog', { name: 'New task block' });
		const content = dialog.locator('.modal-content');
		await expect(dialog.locator('#activity-text')).toBeFocused();
		await expect(dialog).toHaveClass(/assumed-keyboard/);
		await expect
			.poll(() => dialog.locator('.panel').evaluate((el) => el.getBoundingClientRect().height))
			.toBeGreaterThan(844 * 0.9);

		// Everything in the form scrolls up above where the keys are.
		const keyboardTop = 844 * 0.5;
		const last = dialog.locator('.modal-content > *').last();
		await content.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
		// To the pixel: a scroll offset is whole and a layout is not.
		await expect
			.poll(() => last.evaluate((el) => el.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(keyboardTop + 1);

		// A field tapped under the keys is lifted above them.
		await content.evaluate((el) => el.scrollTo({ top: 0 }));
		const duration = dialog.locator('[name="durationMinutes"]');
		await duration.focus();
		await expect
			.poll(() => duration.evaluate((el) => el.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(keyboardTop);
		await page.screenshot({ path: 'test-results/plan-phone-unreported-keyboard.png' });

		// Once a keyboard is reported, nothing is assumed again.
		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', {
				configurable: true,
				value: window.innerHeight - 320
			});
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect(dialog).toHaveClass(/(^|\s)keyboard(\s|$)/);
		await expect(dialog).not.toHaveClass(/assumed-keyboard/);
		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', { configurable: true, value: window.innerHeight });
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect(dialog).not.toHaveClass(/(^|\s)keyboard(\s|$)/);
		await dialog.locator('#activity-text').focus();
		await expect(dialog).not.toHaveClass(/assumed-keyboard/);
	});

	test('the sheet fills what the keyboard leaves and scrolls', async ({ page }) => {
		await register(page, testEmail('plan-sheet-scroll'));
		await visit(page, '/calendar/calendar');
		await page.getByRole('button', { name: 'New task block' }).click();
		const dialog = page.getByRole('dialog', { name: 'New task block' });
		const content = dialog.locator('.modal-content');

		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', {
				configurable: true,
				value: window.innerHeight - 320
			});
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect(dialog).not.toHaveClass(/minimized/);
		// Half of what the keyboard leaves is a header and one field; the sheet
		// takes all of it instead.
		await expect
			.poll(() => dialog.locator('.panel').evaluate((el) => el.getBoundingClientRect().height))
			.toBeGreaterThan((844 - 320) * 0.9);
		// Grown to the top of the screen, it keeps clear of the status bar: the
		// half sheet needs no safe area, the whole-height one does.
		await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '30px'));
		// Measured once the sheet has slid in: on its way up it is below the bar.
		await dialog
			.locator('.panel')
			.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
		const headerTop = await dialog
			.locator('header')
			.first()
			.evaluate((el) => el.getBoundingClientRect().top);
		expect(headerTop).toBeGreaterThanOrEqual(30);
		await page.evaluate(() => document.documentElement.style.removeProperty('--safe-top'));
		await expect
			.poll(() => content.evaluate((el) => el.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(844 - 320);
		// The activity and its category are both above the keyboard.
		for (const field of ['#activity-text', '[name="newActivityCategoryId"]']) {
			const bottom = await dialog
				.locator(field)
				.evaluate((el) => el.getBoundingClientRect().bottom);
			expect(bottom).toBeLessThanOrEqual(844 - 320);
		}

		/*
		 * The Android app pans instead of resizing: the visible part moves down
		 * and the sheet has to move with it, or it ends that far above the
		 * keyboard with the calendar showing in the gap.
		 */
		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', {
				configurable: true,
				value: window.innerHeight - 320 - 150
			});
			Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 150 });
			viewport.dispatchEvent(new Event('scroll'));
		});
		await expect.poll(() => dialog.evaluate((el) => el.getBoundingClientRect().top)).toBe(150);
		await expect
			.poll(() => content.evaluate((el) => el.getBoundingClientRect().bottom))
			.toBeLessThanOrEqual(844 - 320);
		await page.evaluate(() => {
			const viewport = window.visualViewport!;
			Object.defineProperty(viewport, 'height', {
				configurable: true,
				value: window.innerHeight - 320
			});
			Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 0 });
			viewport.dispatchEvent(new Event('resize'));
		});
		await expect.poll(() => dialog.evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
		await expect(
			dialog.locator('header').first().getByRole('button', { name: 'Add', exact: true })
		).toBeVisible();

		await content.evaluate((el) => el.scrollTo({ top: 0 }));
		const box = (await content.boundingBox())!;
		const x = box.x + box.width - 8;
		const from = box.y + box.height - 12;
		const to = box.y + 12;
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [{ x, y: from }]
		});
		for (let step = 1; step <= 8; step += 1) {
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x, y: from + ((to - from) * step) / 8 }]
			});
		}
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
		await expect(dialog).not.toHaveClass(/minimized/);
		await page.screenshot({
			path: 'test-results/plan-phone-keyboard-light.png',
			animations: 'disabled'
		});
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		await page.screenshot({
			path: 'test-results/plan-phone-keyboard-dark.png',
			animations: 'disabled'
		});
		await page.evaluate(() => (document.documentElement.dataset.theme = 'light'));

		await dialog.locator('[data-picker="mode"] button').click();
		await dialog.getByRole('option', { name: 'Category' }).click();
		await expect(dialog).not.toHaveClass(/minimized/);
		await expect(dialog.locator('header').first().locator('[data-block-heading]')).toBeHidden();
		await page.setViewportSize({ width: 1200, height: 900 });
		await page.screenshot({ path: 'test-results/plan-desktop-dialog.png', animations: 'disabled' });
	});

	/*
	 * A real tap, not two dispatched pointer events: a finger also sends the
	 * tap again as mouse events once it lifts, and those landed on the sheet
	 * and took focus out of the name field — no keyboard, a second tap needed.
	 */
	test('a real tap opens the sheet on the activity, focused', async ({ page }) => {
		await register(page, testEmail('plan-real-tap'));
		await visit(page, '/calendar/calendar');
		const body = page.locator('.ec-body').first();
		const box = (await body.boundingBox())!;
		await page.touchscreen.tap(box.x + box.width / 2, box.y + 60);

		const dialog = page.getByRole('dialog', { name: 'New task block' });
		await expect(dialog).toBeVisible();
		const name = dialog.locator('#activity-text');
		await expect(name).toBeFocused();
		await page.waitForTimeout(400);
		await expect(name).toBeFocused();

		// The activity is the first thing in the sheet, with nothing above it.
		const first = await dialog
			.locator('.modal-content form')
			.evaluate((form) => form.querySelector('input:not([type=hidden]), select')?.id);
		expect(first).toBe('activity-text');
		expect(await dialog.locator('.modal-content').evaluate((el) => el.scrollTop)).toBe(0);
	});

	test('the sheet a tap opened still scrolls under a finger', async ({ page }) => {
		await register(page, testEmail('plan-tap-scroll'));
		await visit(page, '/calendar/calendar');
		const body = page.locator('.ec-body').first();
		const box = (await body.boundingBox())!;
		await page.touchscreen.tap(box.x + box.width / 2, box.y + 60);

		const dialog = page.getByRole('dialog', { name: 'New task block' });
		await expect(dialog).toBeVisible();
		// Past the calendar's own long press, which used to go on running
		// after the tap and cancel every drag on the page from then on.
		await page.waitForTimeout(1500);

		await page.evaluate(() => {
			const w = window as unknown as { prevented: number };
			w.prevented = 0;
			addEventListener('touchmove', (e) => {
				if (e.defaultPrevented) w.prevented++;
			});
		});
		const name = (await dialog.locator('#activity-text').boundingBox())!;
		const x = name.x + name.width / 2;
		const y = name.y + name.height / 2;
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
		for (let step = 1; step <= 5; step++) {
			await cdp.send('Input.dispatchTouchEvent', {
				type: 'touchMove',
				touchPoints: [{ x, y: y - step * 20 }]
			});
		}
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

		expect(await page.evaluate(() => (window as unknown as { prevented: number }).prevented)).toBe(
			0
		);
	});

	/*
	 * A press is answered before the finger lifts, and a tap under a block that
	 * has just ended follows on from it rather than overlapping it.
	 */
	test('a press draws the block at once, and a tap chains onto the block before', async ({
		page
	}) => {
		await register(page, testEmail('plan-press-chain'));
		await visit(page, '/calendar/calendar');
		const origin = new URL(page.url()).origin;
		const today = await page.evaluate(() => {
			const d = new Date();
			return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		});
		const options = await page.request.get('/api/capture-options');
		const categoryId = ((await options.json()) as { categories: { id: number }[] }).categories[0]
			?.id;
		const created = await page.request.post('/calendar/calendar?/createExceptional', {
			headers: { origin },
			form: {
				date: today,
				startTime: '09:00',
				durationMinutes: '90',
				mode: 'category',
				categoryId: String(categoryId),
				label: 'ends at half past'
			}
		});
		expect(created.ok()).toBe(true);
		await visit(page, `/calendar/calendar?view=day&from=${today}`);
		const before = page.locator('.ec-event', { hasText: 'ends at half past' });
		await before.scrollIntoViewIfNeeded();
		const box = (await before.boundingBox())!;
		// A quarter of an hour under its end: 10:45, in the hour from 10:00.
		const perMinute = box.height / 90;
		const at = { x: box.x + box.width / 2, y: box.y + box.height + 15 * perMinute };
		const press = (type: string) =>
			page.dispatchEvent('.ec-body', type, {
				pointerType: 'touch',
				isPrimary: true,
				clientX: at.x,
				clientY: at.y
			});

		await press('pointerdown');
		// Drawn under the finger before it lifts, starting where the block ends.
		const ghost = page.locator('.og-event--preview');
		await expect(ghost).toBeVisible();
		const drawn = (await ghost.boundingBox())!;
		expect(Math.abs(drawn.y - (box.y + box.height))).toBeLessThan(3);

		await press('pointerup');
		const dialog = page.getByRole('dialog', { name: 'New task block' });
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('[name="startTime"]')).toHaveValue('10:30');
	});

	test('swiping down puts the sheet down, and swiping up brings it back', async ({ page }) => {
		await register(page, testEmail('plan-sheet-expand'));
		await visit(page, '/calendar/calendar');
		await page.getByRole('button', { name: 'New task block' }).click();
		const dialog = page.getByRole('dialog', { name: 'New task block' });
		await expect(dialog).not.toHaveClass(/minimized/);
		const header = dialog.locator('header').first();
		let box = (await header.boundingBox())!;
		const x = box.x + box.width / 2;
		await header.dispatchEvent('pointerdown', { pointerId: 1, clientX: x, clientY: box.y + 5 });
		await header.dispatchEvent('pointermove', { pointerId: 1, clientX: x, clientY: box.y + 200 });
		await header.dispatchEvent('pointerup', { pointerId: 1, clientX: x, clientY: box.y + 200 });
		// Down puts it down rather than closing it.
		await expect(dialog).toHaveClass(/minimized/);
		await expect(dialog).toBeVisible();
		box = (await header.boundingBox())!;
		await header.dispatchEvent('pointerdown', { pointerId: 1, clientX: x, clientY: box.y + 55 });
		await header.dispatchEvent('pointermove', { pointerId: 1, clientX: x, clientY: box.y });
		await header.dispatchEvent('pointerup', { pointerId: 1, clientX: x, clientY: box.y });
		await expect(dialog).not.toHaveClass(/minimized/);
	});

	test('press and hold on the grid opens a new block there', async ({ page }) => {
		await register(page, testEmail('plan-hold'));
		await visit(page, '/calendar/calendar');

		const body = page.locator('.ec-body').first();
		await expect(body).toBeVisible();
		const box = (await body.boundingBox())!;

		const y = box.y + box.height * 0.53;
		await page.mouse.move(box.x + box.width / 2, y);
		await page.dispatchEvent('.ec-body', 'pointerdown', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: box.x + box.width / 2,
			clientY: y
		});
		// Longer than the hold, and then the release the finger would make.
		await page.waitForTimeout(700);
		await page.dispatchEvent('.ec-body', 'pointerup', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: box.x + box.width / 2,
			clientY: y
		});

		await expect(page.getByRole('heading', { name: 'New task block' })).toBeVisible();
		// On the hour the finger landed in, not on the quarter: the grid's middle
		// is not on an hour, and the form says the hour.
		await expect(page.locator('[name="startTime"]').first()).toHaveValue(/^\d\d:00$/);
	});

	test('a swipe over the grid is a scroll, not a new block', async ({ page }) => {
		await register(page, testEmail('plan-swipe'));
		await visit(page, '/calendar/calendar');

		const body = page.locator('.ec-body').first();
		const box = (await body.boundingBox())!;
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;

		await page.dispatchEvent('.ec-body', 'pointerdown', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: x,
			clientY: y
		});
		await page.dispatchEvent('.ec-body', 'pointermove', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: x,
			clientY: y - 80
		});
		await page.waitForTimeout(700);
		await page.dispatchEvent('.ec-body', 'pointerup', {
			pointerType: 'touch',
			isPrimary: true,
			clientX: x,
			clientY: y - 80
		});

		await expect(page.getByRole('heading', { name: 'New task block' })).toHaveCount(0);
	});
});

test('a mouse drag moves a block, and a Ctrl drag copies it', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 1280, height: 900 });
	await register(page, testEmail('plan-drag-choice'));
	await visit(page, '/calendar/calendar?view=week');
	await page.getByRole('button', { name: 'New task block' }).click();
	const editor = page.getByRole('dialog', { name: 'New task block' });
	await editor.locator('#activity-text').fill('Move or copy me');
	await editor.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(editor).toBeHidden();
	const block = page
		.locator('.ec-event.ec-draggable')
		.filter({ hasText: 'Move or copy me' })
		.first();
	await expect(block).toBeVisible();
	const named = page.locator('.ec-event.ec-draggable').filter({ hasText: 'Move or copy me' });
	const choice = page.getByRole('dialog', { name: 'Place task block' });

	// Plain: it moves, and nothing is asked — the question is for a finger,
	// which has no Ctrl to hold.
	const box = (await block.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + 20);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width / 2, box.y + 100, { steps: 12 });
	await page.mouse.up();
	await expect(choice).toBeHidden();
	await expect.poll(async () => (await block.boundingBox())?.y ?? 0).not.toBe(box.y);
	await expect(named).toHaveCount(1);

	// With Ctrl held: a copy, the original left where it was.
	const moved = (await block.boundingBox())!;
	await page.keyboard.down('Control');
	await page.mouse.move(moved.x + moved.width / 2, moved.y + 20);
	await page.mouse.down();
	await page.mouse.move(moved.x + moved.width / 2, moved.y + 100, { steps: 12 });
	await page.mouse.up();
	await page.keyboard.up('Control');
	await expect(choice).toBeHidden();
	await expect.poll(() => named.count()).toBe(2);
});

/** What a tap on a block must not leave behind. */
test.describe('tapping a block', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	/**
	 *
	 * A tap raises `mouseenter` and never raises `mouseleave`, so the hover card
	 * appeared over the grid on the first tap and stayed for the session —
	 * including after the editor that same tap opened had been cancelled.
	 */
	test('tapping a block leaves no hover card behind', async ({ page }) => {
		await register(page, testEmail('plan-hover'));
		await visit(page, '/calendar/calendar');

		const block = page.locator('.ec-event.ec-draggable').first();
		await expect(block).toBeVisible();
		await block.dispatchEvent('mouseenter');
		await page.waitForTimeout(200);

		expect(await page.locator('[data-block-hover]').count()).toBe(0);
	});
});

/**
 * Saving an edit does not blank the form on the way out.
 *
 * `update()` resets the form element by default, and on a phone the round trip
 * is long enough to watch it: every field empties, and then the dialog closes
 * over the empty form it has just made. Nothing wanted that — the form is
 * destroyed on close, and on a failure the reset would throw away what somebody
 * typed.
 */
test.describe('saving a block', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('the fields keep their values until the form is gone', async ({ page }) => {
		await register(page, testEmail('plan-save'));
		await visit(page, '/calendar/calendar');

		// A block already over carries a status mark, and on a phone-width
		// column a tap on its middle lands on the mark rather than the block.
		const block = page.locator('.ec-event:not(:has(.ec-event-mark))').first();
		await expect(block).toBeVisible();
		await block.click();

		const label = page.locator('#block-form [name="label"]');
		await expect(label).toBeVisible();
		await label.fill('Renamed on a phone');

		/*
		 * Watch for the reset rather than for the frame it draws.
		 *
		 * The blank is a frame or two on a fast connection, so racing it from
		 * outside proves nothing — a test that reads the field at the wrong
		 * microsecond passes against the bug, which this one did. But
		 * `form.reset()` dispatches a `reset` event, and that is the thing
		 * itself: one fires if the form is emptied, none if it is left alone.
		 */
		await page.evaluate(() => {
			const form = document.getElementById('block-form');
			(window as unknown as { __reset: boolean }).__reset = false;
			form?.addEventListener('reset', () => {
				(window as unknown as { __reset: boolean }).__reset = true;
			});
		});

		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.locator('#block-form')).toHaveCount(0);

		const wasReset = await page.evaluate(() => (window as unknown as { __reset: boolean }).__reset);
		expect(wasReset, 'the form was blanked while it was still on screen').toBe(false);
	});
});

/**
 * A todo given a time from the block form.
 *
 * Dragging between the grid and the todo strip was the only way on a phone,
 * and a drag on a phone opened a hundred todos over the calendar it was
 * meant to move a block in. The form asks instead: the mode "Existing task"
 * picks one, and saving puts it on the day.
 */
test.describe('an existing task', () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

	test('is put on the day from the new block form', async ({ page }) => {
		test.setTimeout(180_000);
		await register(page, testEmail('plan-existing-task'));
		await visit(page, '/calendar/todo');
		await page
			.getByRole('button', { name: /New task/ })
			.first()
			.click();
		await page.locator('#todo-form [name="heading"]').fill('call the glazier');
		await page.getByRole('button', { name: 'Create task' }).click();
		await expect(page.getByText('call the glazier').first()).toBeVisible({ timeout: 30_000 });

		await visit(page, '/calendar/calendar');
		await page.getByRole('button', { name: 'New task block' }).click();
		await page.getByRole('button', { name: 'Mode' }).click();
		await page.getByRole('option', { name: 'Existing task' }).click();
		await page.getByRole('button', { name: 'Existing task' }).click();
		await page.getByRole('option', { name: 'call the glazier' }).click();
		// A todo happens once, so the form says so without being asked.
		await expect(page.getByRole('button', { name: 'Once only' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await page
			.getByRole('dialog', { name: 'New task block' })
			.getByRole('button', { name: 'Add', exact: true })
			.click();

		await expect(page.locator('.ec-event').filter({ hasText: 'call the glazier' })).toBeVisible();
	});
});
