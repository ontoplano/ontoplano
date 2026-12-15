import type { Translate } from '$lib/i18n/core';
import { leadLabel } from '$lib/reminder-lead';
import { titleLine } from '$lib/markdown-plain';

/**
 * What a reminder notification says, in one place for every way it arrives.
 *
 * It said the thing's name and a clock reading, and the phone's own alarm
 * said "Ontoplano" over the name. Neither answered the two questions a
 * notification is read for: is this the reminder I set on this one, or the one
 * every block of its category gets — and how long have I got. So the title is
 * the thing, and the line under it is where the reminder comes from, how far
 * off the thing is, and the time it starts: "Category · in 10 min · 14:30".
 */
export type ReminderSource = 'task' | 'activity' | 'category' | 'tag';

const SOURCE_KEYS = {
	task: 'reminderNotice.task',
	activity: 'reminderNotice.activity',
	category: 'reminderNotice.category',
	tag: 'reminderNotice.tag'
} as const;

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 24 * 60;

export function reminderNotice(
	t: Translate,
	reminder: {
		message: string;
		/** When it rings, as the naive wall clock reminders store. */
		remindAt: string;
		/** When the thing starts, the same way; null for a reminder about no time. */
		startsAt?: string | null;
		source?: ReminderSource | null;
	},
	/** `HH:MM` as the account reads a clock. Left out, as stored. */
	clock: (hhmm: string) => string = (hhmm) => hhmm
): { title: string; body: string } {
	const title = titleLine(reminder.message);
	const parts: string[] = [];
	if (reminder.source) parts.push(t(SOURCE_KEYS[reminder.source]));
	if (reminder.startsAt) {
		const lead = Math.round(
			(Date.parse(`${reminder.startsAt.slice(0, 19)}Z`) -
				Date.parse(`${reminder.remindAt.slice(0, 19)}Z`)) /
				MS_PER_MINUTE
		);
		if (lead > 0)
			parts.push(
				t('reminderNotice.in', {
					lead: lead === MINUTES_PER_DAY ? t('reminderNotice.oneDay') : leadLabel(t, lead)
				})
			);
		else parts.push(t('reminderNotice.now'));
		parts.push(clock(reminder.startsAt.slice(11, 16)));
	} else {
		parts.push(clock(reminder.remindAt.slice(11, 16)));
	}
	return { title, body: parts.join(' · ') };
}
