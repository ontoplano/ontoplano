import { describe, expect, test } from 'vitest';
import { reminderNotice } from './reminder-notice';
import type { Translate } from './i18n/core';

/** The English words, without loading a catalogue. */
const WORDS: Record<string, string> = {
	'reminderNotice.task': 'Task',
	'reminderNotice.category': 'Category',
	'reminderNotice.in': 'in {lead}',
	'reminderNotice.now': 'starting now',
	'reminderNotice.oneDay': '1 day',
	'tasks.plan.leadMinutes': '{count} min',
	'tasks.plan.leadHours': '{count} h',
	'tasks.plan.leadDays': '{count} days'
};
const t = ((key: string, values: Record<string, unknown> = {}) =>
	(WORDS[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name]))) as Translate;

describe('what a reminder notification says', () => {
	test('the thing, then where it comes from, how long, and when', () => {
		expect(
			reminderNotice(t, {
				message: 'Gym',
				remindAt: '2026-08-20T17:50:00',
				startsAt: '2026-08-20T18:00:00',
				source: 'category'
			})
		).toEqual({ title: 'Gym', body: 'Category · in 10 min · 18:00' });
	});

	test('a day ahead says a day, and the clock is the account’s', () => {
		const notice = reminderNotice(
			t,
			{
				message: 'Flight',
				remindAt: '2026-08-19T18:00:00',
				startsAt: '2026-08-20T18:00:00',
				source: 'task'
			},
			() => '6:00 PM'
		);
		expect(notice.body).toBe('Task · in 1 day · 6:00 PM');
	});

	test('at the start, and with nothing to start, it says so plainly', () => {
		expect(
			reminderNotice(t, {
				message: 'Now',
				remindAt: '2026-08-20T18:00:00',
				startsAt: '2026-08-20T18:00:00',
				source: 'task'
			}).body
		).toBe('Task · starting now · 18:00');
		// A bill or an alarm: no source and no start, the time it rings.
		expect(reminderNotice(t, { message: 'Rent', remindAt: '2026-08-20T09:00:00' }).body).toBe(
			'09:00'
		);
	});
});
