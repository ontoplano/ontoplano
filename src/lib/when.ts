/**
 * How a moment is written down, in one place.
 *
 * Every screen used to call `toLocaleTimeString` or `toLocaleDateString` with
 * its own options, which meant thirty-seven small decisions about the same
 * question and no way to answer it once. The visible symptom was the clock:
 * some screens said `16:00` because they passed `hour12: false`, others said
 * `4 PM` because they passed nothing and let the locale decide, and nobody
 * could choose.
 *
 * So: one module, three questions.
 *
 * **Which clock.** `auto` asks the language what it does — English says four
 * in the afternoon, Portuguese and German say sixteen — and `12`/`24` are a
 * person overruling that for their own account. The default is `auto` because
 * the language is right far more often than not, and it is a *setting* because
 * "far more often than not" is not always.
 *
 * **Which zone.** Always the account's, never the machine's. A phone in
 * another country should still show the day you planned.
 *
 * **Which shape.** Named shapes rather than options objects, so that "the time
 * of day" looks the same everywhere it appears and changing what that means is
 * one edit. A caller that needs something genuinely one-off passes `extra`,
 * and that stays visible as the exception it is.
 *
 * The shapes, and the one to reach for:
 *
 * - a day — `dayOf` (`Sep 12`), or `dateOf` with its year (`Sep 12, 2026`);
 * - a day and a time — `momentOf` (`Sep 12, 2026, 4:00 PM`);
 * - a span of days — `rangeOf` (`Sep 7 – 13, 2026`);
 * - how long ago — `agoOf` (`3 days ago`);
 * - a civil date, the stored `YYYY-MM-DD` of a day with no time or zone —
 *   `civilOf`. Never print the stored string itself: `2026-09-12` is how the
 *   database writes a day, not how a person reads one.
 */
import type { Locale } from '$lib/i18n/locales';

/** What a person can choose. `auto` defers to the language. */
const CLOCKS = ['auto', '12', '24'] as const;
export type Clock = (typeof CLOCKS)[number];

export function isClock(value: unknown): value is Clock {
	return typeof value === 'string' && (CLOCKS as readonly string[]).includes(value);
}

/** How the app is being read: the language, the zone, and the chosen clock. */
export type When = {
	locale: Locale;
	/** An IANA zone. The account's, not the machine's. */
	tz: string;
	clock: Clock;
};

/**
 * `hour12` for `Intl`, or undefined to let the language decide.
 *
 * Undefined rather than a computed boolean on `auto`: asking `Intl` what the
 * language does and then telling it the answer is a way to be subtly wrong
 * about a locale whose answer is neither — `hourCycle` has four values and
 * `hour12` has two.
 */
function hour12Of(clock: Clock): boolean | undefined {
	if (clock === '12') return true;
	if (clock === '24') return false;
	return undefined;
}

/** Whatever a caller has: an instant, a naive wall-clock string, or a date. */
export type Moment = Date | string | number;

/**
 * A `Date` from any of the shapes a caller has.
 *
 * A naive `YYYY-MM-DDTHH:MM` has no zone on it and means a wall-clock time —
 * see `$lib/services/time`. Read as-is it would be treated as UTC and shift by
 * the offset, which is the bug that made "Gym at 18:00" show as 15:00 in
 * São Paulo. Here it is read as already being in the account's zone, so the
 * formatter must not shift it again: `naive` says so.
 */
function parse(moment: Moment): { at: Date; naive: boolean } {
	if (moment instanceof Date) return { at: moment, naive: false };
	if (typeof moment === 'number') return { at: new Date(moment), naive: false };

	const hasZone = /[zZ]$|[+-]\d\d:?\d\d$/.test(moment);
	if (hasZone) return { at: new Date(moment), naive: false };

	// A bare date, or a date and a time, written in the reader's own zone.
	const padded = moment.length === 10 ? `${moment}T00:00:00` : moment;
	return { at: new Date(`${padded}Z`), naive: true };
}

function formatWith(moment: Moment, when: When, options: Intl.DateTimeFormatOptions): string {
	const { at, naive } = parse(moment);
	if (Number.isNaN(at.getTime())) return '';
	return new Intl.DateTimeFormat(when.locale, {
		// A naive value is already in the reader's zone; shifting it again is
		// the whole bug this distinction exists to prevent.
		timeZone: naive ? 'UTC' : when.tz,
		...options
	}).format(at);
}

/** The time of day: `16:00`, or `4:00 PM` where that is what the clock means. */
export function timeOf(moment: Moment, when: When, extra: Intl.DateTimeFormatOptions = {}): string {
	return formatWith(moment, when, {
		hour: 'numeric',
		minute: '2-digit',
		hour12: hour12Of(when.clock),
		...extra
	});
}

/** A stored wall-clock time of day: `16:00`, seconds optional. */
const WALL_CLOCK = /^\d{2}:\d{2}(:\d{2})?$/;

/**
 * A block's stored `HH:MM` as this account reads a clock: `16:00` or `4:00 PM`.
 *
 * A start time is kept as the naive string a `<input type="time">` writes, and
 * printing that string as-is is how the board kept saying `14:00` to somebody
 * who had chosen the 12-hour clock. Anything that is not such a string is
 * returned unchanged rather than guessed at.
 */
export function clockOf(hhmm: string | null | undefined, when: When): string {
	if (!hhmm) return '';
	if (!WALL_CLOCK.test(hhmm)) return hhmm;
	return timeOf(`1970-01-01T${hhmm}`, when);
}

/**
 * The day a moment falls on, where the reader is: `2026-09-21`.
 *
 * Not `toISOString().slice(0, 10)`, which is the day in UTC — and at nine in
 * the evening in São Paulo that is tomorrow. Forms that default to "today"
 * offered the wrong one for the last three hours of every day, which is
 * exactly when somebody writing down what they did is likely to be doing it.
 *
 * The account's zone rather than the browser's: a person in an airport is
 * still living in the week they planned.
 */
export function dayStamp(moment: Moment, when: When): string {
	const { at, naive } = parse(moment);
	if (Number.isNaN(at.getTime())) return '';
	// `en-CA` writes a date as `2026-09-21`, which is the shape everything
	// here stores and compares.
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: naive ? 'UTC' : when.tz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(at);
}

/** Today, where the reader is. */
export function today(when: When): string {
	return dayStamp(new Date(), when);
}

/** A day, the short way: `10 Sep`, `Sep 10`, `10 de set.` — the language decides. */
export function dayOf(moment: Moment, when: When, extra: Intl.DateTimeFormatOptions = {}): string {
	return formatWith(moment, when, { day: 'numeric', month: 'short', ...extra });
}

/** A day with its year, for anything that can be more than a year old. */
export function dateOf(moment: Moment, when: When, extra: Intl.DateTimeFormatOptions = {}): string {
	return formatWith(moment, when, { day: 'numeric', month: 'short', year: 'numeric', ...extra });
}

/** A day and a time together, for a log or a receipt. */
export function momentOf(
	moment: Moment,
	when: When,
	extra: Intl.DateTimeFormatOptions = {}
): string {
	return formatWith(moment, when, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		hour12: hour12Of(when.clock),
		...extra
	});
}

/**
 * A civil date, as a person reads it: `Sep 12, 2026`.
 *
 * For the `YYYY-MM-DD` a day is stored as — when a movement happened, what a
 * diary entry is for, the day a todo was put on. It has no zone, so none is
 * applied: the twelfth is the twelfth wherever it is read.
 */
export function civilOf(
	day: string | null | undefined,
	when: When,
	extra: Intl.DateTimeFormatOptions = {}
): string {
	return day ? dateOf(day.slice(0, 10), when, extra) : '';
}

/**
 * Two days as one span: `Sep 7 – 13, 2026`, `7–13 de set. de 2026`.
 *
 * `formatRange` rather than two dates and a dash: the language knows where the
 * year goes, and that a span inside one month says the month once. Two
 * formatted dates joined by hand were how a week came out as "Sep 7 – Sep 13
 * 2026", with no comma and the month said twice.
 */
export function rangeOf(
	start: Moment,
	end: Moment,
	when: When,
	extra: Intl.DateTimeFormatOptions = {}
): string {
	const from = parse(start);
	const to = parse(end);
	if (Number.isNaN(from.at.getTime()) || Number.isNaN(to.at.getTime())) return '';
	return new Intl.DateTimeFormat(when.locale, {
		timeZone: from.naive && to.naive ? 'UTC' : when.tz,
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		...extra
	}).formatRange(from.at, to.at);
}

/**
 * The name of a month, from a `YYYY-MM` key.
 *
 * Charts and ledgers are grouped by month key, and each of them was building
 * `${key}-15T12:00:00Z` by hand to get a name out of it — the fifteenth at
 * noon UTC, far enough from both edges that no zone can push it into a
 * neighbouring month. Worth having once rather than four times, and worth
 * saying why: the date is arbitrary and the month is the whole point.
 */
/**
 * A month from a query string, or nothing.
 *
 * `2026-02` is a month; `2026-13`, `abc` and the empty value are somebody
 * editing the address bar, and a page must fall back to the account's current
 * month rather than throw a 500 at them.
 */
export function monthParam(value: string | null | undefined): string | undefined {
	return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : undefined;
}

export function monthOf(key: string, when: When, extra: Intl.DateTimeFormatOptions = {}): string {
	const at = new Date(`${key}-15T12:00:00Z`);
	if (Number.isNaN(at.getTime())) return '';
	return new Intl.DateTimeFormat(when.locale, { month: 'short', timeZone: 'UTC', ...extra }).format(
		at
	);
}

/**
 * How long ago, in words: "3h ago", "yesterday", "last week".
 *
 * For a stamp whose exact time matters less than its distance — when a label
 * went on, when an assistant last wrote. `Intl.RelativeTimeFormat` knows what
 * each language does with that, including the languages that have a word for
 * yesterday and the ones that do not.
 *
 * The largest unit that still reads as true: ninety minutes is "1 hour ago"
 * rather than "90 minutes ago", because the point is the distance and not the
 * arithmetic.
 */
export function agoOf(moment: Moment, when: When, now: Date = new Date()): string {
	const { at } = parse(moment);
	if (Number.isNaN(at.getTime())) return '';

	const seconds = Math.round((at.getTime() - now.getTime()) / 1000);
	const rtf = new Intl.RelativeTimeFormat(when.locale, { numeric: 'auto' });

	const scale: [Intl.RelativeTimeFormatUnit, number][] = [
		['year', 31_536_000],
		['month', 2_592_000],
		['week', 604_800],
		['day', 86_400],
		['hour', 3_600],
		['minute', 60]
	];

	for (const [unit, size] of scale) {
		if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
	}
	return rtf.format(seconds, 'second');
}

/** The weekday alone, for a planner column or a habit grid. */
export function weekdayOf(
	moment: Moment,
	when: When,
	extra: Intl.DateTimeFormatOptions = {}
): string {
	return formatWith(moment, when, { weekday: 'short', ...extra });
}

/**
 * `HH:mm` or `h:mm a` as a *pattern*, for the things that are not `Intl`.
 *
 * The planner grid is FullCalendar and takes its own format objects; a `<input
 * type="time">` is the browser's own control and takes none at all. Both still
 * have to agree with the rest of the app about which clock this account reads,
 * so the answer comes from here rather than from a literal in each file.
 */
export function wantsTwelveHour(when: When): boolean {
	const explicit = hour12Of(when.clock);
	if (explicit !== undefined) return explicit;
	return Boolean(
		new Intl.DateTimeFormat(when.locale, { hour: 'numeric' }).resolvedOptions().hour12
	);
}

/**
 * How far into its day a moment is, in minutes, where the reader is: the
 * number a planner's `07:30` is compared against to say whether it has gone by.
 */
export function minutesIntoDay(moment: Moment, when: When): number {
	const { at, naive } = parse(moment);
	if (Number.isNaN(at.getTime())) return 0;
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: naive ? 'UTC' : when.tz,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(at);
	const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
	return part('hour') * 60 + part('minute');
}

/** The step a suggested start time is rounded to: a whole hour. */
const START_STEP_MINUTES = 60;

/**
 * The hour a new task block opens on: the next whole hour where the reader is,
 * as the naive `HH:MM` a block stores.
 *
 * The field used to open empty, and a browser's own time picker then fills the
 * minutes from the clock — so choosing six in the evening gave 18:27, which is
 * almost never what anybody meant. The same bargain `soonest` makes for a
 * reminder, an hour wide: a round number somebody accepts or replaces.
 * Clamped to the last whole hour of the day rather than wrapping into
 * tomorrow, because the day field beside it says which day and moving that
 * from under somebody is worse than a tight hour.
 */
export function nextHourOf(when: When, now: Moment = new Date()): string {
	const minutes = minutesIntoDay(now, when);
	const rounded = Math.ceil(minutes / START_STEP_MINUTES) * START_STEP_MINUTES;
	const last = Math.floor((24 * 60 - 1) / START_STEP_MINUTES) * START_STEP_MINUTES;
	return `${String(Math.min(rounded, last) / START_STEP_MINUTES).padStart(2, '0')}:00`;
}
