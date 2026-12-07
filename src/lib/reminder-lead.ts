import type { Translate } from '$lib/i18n/core';

/**
 * How long before something a reminder may ring, and how that is said.
 *
 * One number for every place a lead is checked — a block's own, a rule's, a
 * reminder row's — so they cannot disagree about what is allowed. It was a
 * day, which made "three days before" impossible; there is no good reason for
 * a ceiling at all, so it is ten years, which only stops a typo of a number.
 */
export const MAX_LEAD_MINUTES = 10 * 365 * 24 * 60;

/** The units a lead is typed in. No months or years: days say those well enough. */
export const LEAD_UNITS = [
	{ key: 'minutes', minutes: 1 },
	{ key: 'hours', minutes: 60 },
	{ key: 'days', minutes: 24 * 60 }
] as const;
export type LeadUnit = (typeof LEAD_UNITS)[number]['key'];

/** The largest unit a number of minutes is a whole count of: 2880 is 2 days. */
export function leadParts(minutes: number): { amount: number; unit: LeadUnit } {
	for (const unit of [...LEAD_UNITS].reverse())
		if (minutes > 0 && minutes % unit.minutes === 0)
			return { amount: minutes / unit.minutes, unit: unit.key };
	return { amount: minutes, unit: 'minutes' };
}

export function leadMinutes(amount: number, unit: LeadUnit): number {
	const per = LEAD_UNITS.find((one) => one.key === unit)?.minutes ?? 1;
	return Math.round(amount * per);
}

const DAY = 24 * 60;

/** A lead as somebody says it: "Not at all", "10 min", "2 h", "A day", "3 days". */
export function leadLabel(t: Translate, minutes: number): string {
	if (minutes === 0) return t('tasks.plan.notAtAll');
	if (minutes < 60) return t('tasks.plan.leadMinutes', { count: minutes });
	if (minutes === DAY) return t('tasks.plan.aDay');
	if (minutes % DAY === 0) return t('tasks.plan.leadDays', { count: minutes / DAY });
	return minutes % 60 === 0
		? t('tasks.plan.leadHours', { count: minutes / 60 })
		: t('tasks.plan.leadHoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}
