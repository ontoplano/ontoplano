import type { PlainKey } from './i18n/keys.js';
import type { Translate } from './i18n/core.js';
import type { Calendar } from '@event-calendar/core';
import { CATEGORY_FALLBACK_COLOR } from './colors.js';
import { describeRecurrence, occursOn, parseRecurrence } from './recurrence.js';
import { localDay, offsetAt, pad2, toLocalISOString } from './services/time.js';
import { firstPlainLine, titleLine } from './markdown-plain.js';

/**
 * The default stretch of the day, when the account has not said otherwise.
 *
 * Six to midnight covers a normal waking day without spending a third of the
 * grid on hours nobody plans in. It is only the default: `baseGridOptions`
 * takes whatever the account chose in its preferences.
 */
export const GRID_MIN_TIME = '06:00:00';
export const GRID_MAX_TIME = '24:00:00';

/** `6` → `'06:00:00'`, for a stored whole hour. */
export function hourToTime(hour: number): string {
	return `${String(hour).padStart(2, '0')}:00:00`;
}

/**
 * The stretch of day the grid has to draw, which is not always the one asked for.
 *
 * Preferences hold a window — 06:00 to 22:00, say — and that is the right thing
 * to look at on an ordinary day. It is the wrong thing to obey: a block can be
 * dragged above the first line, created at 04:00 from the form, or arrive in a
 * subscribed calendar from somebody in another timezone, and a window that
 * ignores it draws a grid with a missing block. Nothing tells you it is
 * missing. It is simply not there, and the day looks free.
 *
 * So the window is the asked-for one widened to hold everything on it, at both
 * ends — the same argument reads the same going the other way, and a meeting at
 * 23:30 disappears exactly as quietly as one at 04:00. It never narrows: an
 * empty Tuesday still shows the hours somebody chose to see.
 *
 * All-day events are excluded. They have no hour to make room for, and taking
 * their span literally would open every grid to the full day.
 */
export function windowForEvents(
	asked: { start: number; end: number },
	events: { start?: unknown; end?: unknown; allDay?: boolean }[]
): { start: number; end: number } {
	let start = asked.start;
	let end = asked.end;

	for (const event of events) {
		if (event.allDay) continue;
		const from = asDate(event.start);
		if (!from) continue;
		const to = asDate(event.end) ?? from;

		start = Math.min(start, from.getHours());

		// A block running past midnight has no end hour on this day — it needs
		// the rest of it. Anything else rounds up, so 23:30 asks for 24 rather
		// than for 23 and half a block below the last line.
		const sameDay = to.toDateString() === from.toDateString();
		const endHour = sameDay ? Math.ceil((to.getHours() * 60 + to.getMinutes()) / 60) : 24;
		end = Math.max(end, endHour);
	}

	start = Math.max(0, Math.min(start, 23));
	return { start, end: Math.min(24, Math.max(end, start + 1)) };
}

function asDate(value: unknown): Date | null {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
	if (typeof value === 'string') {
		const parsed = new Date(value);
		return Number.isNaN(parsed.getTime()) ? null : parsed;
	}
	return null;
}
export const GRID_SLOT_DURATION = '00:30:00';
export const GRID_SLOT_MINUTES = 30;
// Drag/resize/select step. Independent from GRID_SLOT_DURATION so the gridlines stay
// readable at 30min while placement is precise to the quarter hour.
export const GRID_SNAP_DURATION = '00:15:00';
// A tap on a phone is a guess at the hour, not at the quarter: the form it opens
// starts on the hour the finger landed in, and is changed there if need be.
export const GRID_TAP_DURATION = '01:00:00';

// Slot heights (px per GRID_SLOT_MINUTES) the zoom control steps through.
export const GRID_ZOOM_LEVELS = [16, 24, 36, 52, 72, 96];
export const GRID_DEFAULT_ZOOM_INDEX = 1;
// Below this rendered height a block can't fit a legible line of text, so the title is
// dropped and the block reads as a plain colour bar (hover or zoom in for the details).
export const GRID_MIN_TEXT_PX = 18;
// …but down to this one the name still fits in smaller type, which is what a
// half-hour block at the tightest zoom is: a name in small letters beats a bar.
export const GRID_MIN_SMALL_TEXT_PX = 12;

/**
 * How tall a block has to be before it says *when* as well as *what*.
 *
 * Two lines of the block's own type plus its padding. Below this the name is
 * the one that survives — a block that has to choose says what it is, because
 * its position already says roughly when.
 */
export const GRID_MIN_TIME_PX = 34;

export interface GridCategory {
	id: number;
	name?: string | null;
	color?: string | null;
}

/** What every block on the grid carries, whether it repeats or happens once. */
interface GridBlockInput {
	id: number;
	startTime: string;
	durationMinutes: number;
	mode: 'category' | 'activity' | 'workout';
	categoryId: number | null;
	activityId: number | null;
	categoryName?: string | null;
	activityName?: string | null;
	activityCategoryId?: number | null;
	workoutId?: number | null;
	workoutName?: string | null;
	label?: string | null;
	active: boolean;
	/** The notebook it is filed under, drawn small under the time. */
	notebookTitle?: string | null;
}

export interface GridSlotInput extends GridBlockInput {
	weekday: number;
	/** How often it comes round. Absent is weekly, which is what it used to be. */
	recurrence?: string | null;
}

export interface GridExceptionalInput extends GridBlockInput {
	date: string;
	status?: string;
}

export interface SlotPlacement {
	weekday: number;
	startTime: string;
	durationMinutes: number;
}

/**
 * One occurrence, named by its block and its date.
 *
 * Skipping and moving are things done to a single occurrence, and a block that
 * comes back every two days has four of them in a week. Naming them by block
 * alone made "skip this one" either do nothing or grey out all four, depending
 * on which day it fell on.
 */
export function occurrenceKey(slotId: number, date: string): string {
	return `${slotId}|${date}`;
}

export interface BuildEventsOptions {
	/** Occurrences the person skipped, as `occurrenceKey` strings. */
	suppressed?: Set<string>;
	/** Occurrences moved elsewhere; drawn at their new time, not this one. */
	moved?: Set<string>;
}

export type GridEventKind = 'slot' | 'exceptional';

export function encodeEventId(kind: GridEventKind, refId: number): string {
	return `${kind}:${refId}`;
}

export function decodeEventId(id: string | number): { kind: GridEventKind; refId: number } | null {
	const raw = String(id);
	const sep = raw.indexOf(':');
	if (sep === -1) return null;
	const kind = raw.slice(0, sep);
	const refId = Number(raw.slice(sep + 1));
	if ((kind !== 'slot' && kind !== 'exceptional') || !Number.isFinite(refId)) return null;
	return { kind, refId };
}

export function parseLocalDate(dateStr: string): Date {
	return new Date(`${dateStr}T00:00:00`);
}

/**
 * Whether an event belongs on this day's list.
 *
 * A timed one belongs to the day it starts. An all-day one to every day it
 * covers: its end is the morning after its last day, as the calendar format
 * writes it, so a five-day holiday is on five lists and not only the first.
 */
export function fallsOn(
	event: { start?: unknown; end?: unknown; allDay?: boolean },
	date: string
): boolean {
	if (!(event.start instanceof Date)) return false;
	const first = localDay(event.start);
	if (!event.allDay || !(event.end instanceof Date)) return first === date;
	const after = localDay(event.end);
	return first <= date && (date < after || date === first);
}

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/**
 * The account's zone, as the calendar library takes one: a fixed `±HH:MM`.
 *
 * Left to itself the library reads "now" from the browser, so a browser that
 * reports UTC — Firefox resisting fingerprinting does, and so does a machine
 * nobody set a zone on — drew the now line and today's column three hours
 * ahead for somebody in São Paulo. The offset is the one in force at `at`;
 * the library has no notion of a zone changing its offset mid-view.
 */
export function gridTimeZone(tz: string, at: Date = new Date()): string {
	const minutes = Math.round(offsetAt(at, tz) / MS_PER_MINUTE);
	const sign = minutes < 0 ? '-' : '+';
	const abs = Math.abs(minutes);
	return `${sign}${pad2(Math.floor(abs / MINUTES_PER_HOUR))}:${pad2(abs % MINUTES_PER_HOUR)}`;
}

/**
 * Events with their dates as floating wall-clock strings.
 *
 * Every block here is built as a browser-local `Date` meaning a wall-clock
 * time. Under an explicit `timeZone` the library re-reads a `Date` in the
 * browser's zone and shifts it into the calendar's, which would move every
 * block by the difference; a string with no offset is taken as already being
 * in the calendar's zone, which is what these are.
 */
export function floatingEvents<E extends { start?: unknown; end?: unknown }>(events: E[]): E[] {
	const floating = (d: unknown) => (d instanceof Date ? toLocalISOString(d) : d);
	return events.map((e) => ({ ...e, start: floating(e.start), end: floating(e.end) }));
}

export function formatClock(d: Date): string {
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Weekly slots are recurring (Monday-indexed weekday), so each is projected onto
// a concrete date before rendering. The window is seven consecutive days starting
// at `fromStr`, which contains every weekday exactly once — so the projection is
// the first occurrence of that weekday at or after the window start. When the
// window happens to start on a Monday this is the plain Monday + weekday offset.
export function weekdayToDate(fromStr: string, weekday: number): Date {
	const from = parseLocalDate(fromStr);
	const offset = (weekday - dateToWeekday(from) + 7) % 7;
	return new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
}

export function dateToWeekday(d: Date): number {
	const dow = d.getDay();
	return dow === 0 ? 6 : dow - 1;
}

function combineDateAndClock(base: Date, hhmm: string): Date {
	const [h, m] = hhmm.split(':').map(Number);
	return new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m, 0, 0);
}

/** The Health accent, worn by a block that is a workout. Kept here beside the
 *  other colour decisions rather than imported, so this module stays the one
 *  place that says what a block looks like. */
const WORKOUT_COLOR = '#0f766e';

export function categoryColor(categories: GridCategory[], categoryId: number | null): string {
	if (!categoryId) return CATEGORY_FALLBACK_COLOR;
	const cat = categories.find((c) => c.id === categoryId);
	return cat?.color ?? CATEGORY_FALLBACK_COLOR;
}

function categoryLabel(categories: GridCategory[], categoryId: number | null): string | null {
	if (!categoryId) return null;
	return categories.find((c) => c.id === categoryId)?.name ?? null;
}

function effectiveCategoryId(item: {
	categoryId: number | null;
	activityCategoryId?: number | null;
}): number | null {
	return item.categoryId ?? item.activityCategoryId ?? null;
}

/**
 * A block's category colour, handed to CSS rather than painted here.
 *
 * The grid used to be a field of saturated rectangles: every block was its
 * category at full strength, so six hours of work on a Tuesday was three
 * hundred pixels of solid blue and the week read as a colour chart rather than
 * as a schedule. The colour is meant to *identify* a block, and identifying
 * does not need the whole surface — a tint and a spine do it, and leave the eye
 * free to read shape and density, which is what a week is looked at for.
 *
 * It is a custom property rather than a background because the mix depends on
 * the theme: 18% of a hue on white is a tint, and 18% on near-black is nothing.
 * This module does not know which theme is on and should not have to.
 *
 * It also retires `contrastText`, which picked white or near-black ink by
 * luminance — the right answer to the wrong question. White on the kitchen's
 * #a16207 passed by a hair and looked it; dark ink on a tint of the same hue is
 * comfortable at every colour a category can be.
 *
 * `styles` is event-calendar's escape hatch: entries are appended to the
 * element's inline style. Nothing else is passed, because with no
 * `backgroundColor` the library writes no colour declaration at all and the
 * stylesheet is free to own the whole appearance.
 */
export function blockHue(color: string): string {
	// Anything that is not a plain hex could be arbitrary text out of a category
	// row, and this string is concatenated into an inline style.
	const safe = /^#?[0-9a-f]{3,8}$/i.test(color.trim()) ? color.trim() : '';
	if (!safe) return '--block:var(--color-gray-400)';
	return `--block:${safe.startsWith('#') ? safe : `#${safe}`}`;
}

/**
 * What a block is called, in one place.
 *
 * A block is named by what it *is* before what somebody typed on it: an
 * activity has a name, a workout has a title, and a block that only names a
 * category is that category. The label is the exception, not the rule, which
 * is why a list that showed only labels ended up printing "block 47" — and why
 * a workout dropped on the week from the plan drew itself as "Untitled".
 */
/**
 * How long a block's notes may be.
 *
 * It was 300 and called a label, which is what it looked like from the
 * database's side and not what anybody used it for. Somebody writing what a
 * block actually is — the address, what to bring, what it is really about —
 * runs out of room at 300 characters. Shared rather than server-side because
 * the form has to know it too, and two numbers that must agree are one number.
 */
export const MAX_BLOCK_NOTES = 2000;

/**
 * What a block says on the grid.
 *
 * The first line of the notes, never all of them: a block is a rectangle an
 * hour tall and a paragraph does not go in one. Somebody who writes three
 * lines about a meeting still sees the meeting's name on the week.
 */
export function blockName(
	item: Pick<GridSlotInput, 'mode' | 'activityName' | 'workoutName' | 'label' | 'categoryName'>
): string {
	if (item.mode === 'activity' && item.activityName) return item.activityName;
	if (item.mode === 'workout' && item.workoutName) return item.workoutName;
	if (item.label) return firstLine(item.label);
	if (item.categoryName) return item.categoryName;
	return 'Untitled';
}

function firstLine(text: string): string {
	return firstPlainLine(text) || text.trim();
}

function slotToEvent(
	slot: GridSlotInput,
	dayDate: Date,
	categories: GridCategory[],
	opts: BuildEventsOptions
): Calendar.EventInput {
	const start = combineDateAndClock(dayDate, slot.startTime);
	const end = new Date(start.getTime() + slot.durationMinutes * 60_000);
	const bg =
		slot.mode === 'workout' ? WORKOUT_COLOR : categoryColor(categories, effectiveCategoryId(slot));
	const suppressed = opts.suppressed?.has(occurrenceKey(slot.id, localDay(dayDate))) ?? false;
	const inactive = !slot.active || suppressed;
	// A slot skipped for this date is a stand-in for something that isn't
	// happening, so there is nothing meaningful to drag it to.
	const editable = !suppressed;

	const classNames = ['og-event'];
	if (inactive) classNames.push('og-event--inactive');

	return {
		id: encodeEventId('slot', slot.id),
		start,
		end,
		title: blockName(slot),
		// The hue, and nothing else. What is done with it — a tint, a spine, the
		// ink on top — is `layout.css`, because the answer depends on the theme
		// and this module has no idea which one is on. See `blockHue`.
		styles: [blockHue(bg)],
		editable,
		classNames,
		extendedProps: {
			kind: 'slot',
			refId: slot.id,
			mode: slot.mode,
			categoryId: slot.categoryId,
			categoryName: categoryLabel(categories, effectiveCategoryId(slot)),
			activityId: slot.activityId,
			label: slot.label ?? '',
			active: slot.active,
			suppressed,
			recurrence: slot.recurrence ?? null,
			notebookTitle: slot.notebookTitle ?? null
		}
	};
}

function exceptionalToEvent(
	exc: GridExceptionalInput,
	categories: GridCategory[]
): Calendar.EventInput {
	const dayDate = parseLocalDate(exc.date);
	const start = combineDateAndClock(dayDate, exc.startTime);
	const end = new Date(start.getTime() + exc.durationMinutes * 60_000);
	const bg =
		exc.mode === 'workout' ? WORKOUT_COLOR : categoryColor(categories, effectiveCategoryId(exc));

	return {
		id: encodeEventId('exceptional', exc.id),
		start,
		end,
		title: blockName(exc),
		styles: [blockHue(bg)],
		editable: true,
		classNames: ['og-event', 'og-event--exceptional'],
		extendedProps: {
			kind: 'exceptional',
			refId: exc.id,
			mode: exc.mode,
			categoryId: exc.categoryId,
			categoryName: categoryLabel(categories, effectiveCategoryId(exc)),
			activityId: exc.activityId,
			label: exc.label ?? '',
			status: exc.status ?? '',
			notebookTitle: exc.notebookTitle ?? null
		}
	};
}

/**
 * Somebody else's calendar, drawn where it will get in the way.
 *
 * Read-only and immovable, because it is not ours to move: dragging one would
 * be a lie the moment the next fetch overwrote it. Faded and outlined rather
 * than filled, so the week reads as "these are yours, and these are the
 * meetings around them" at a glance.
 */
export function buildSubscribedEvents(
	events: {
		uid: string;
		summary: string;
		start: string;
		end: string;
		allDay: boolean;
		color: string;
		feedName: string;
	}[]
): Calendar.EventInput[] {
	return events.map((event) => ({
		id: `ics:${event.uid}`,
		start: new Date(event.start),
		end: new Date(event.end),
		allDay: event.allDay,
		title: event.summary,
		backgroundColor: 'transparent',
		textColor: event.color,
		borderColor: event.color,
		editable: false,
		startEditable: false,
		durationEditable: false,
		classNames: ['og-event', 'og-event--subscribed'],
		extendedProps: { kind: 'subscribed', feedName: event.feedName }
	}));
}

/**
 * The dates in a window a block actually falls on.
 *
 * The grid used to put every repeating block on its own weekday, once a week,
 * whatever its rule said — so "every three days" and "the first of the month"
 * were saved correctly, generated correctly into occurrences, and then drawn
 * as an ordinary weekly block. The calendar was the one place that never asked
 * how often, and it is the only place anybody looks.
 *
 * A rule can put a block on a date more than once a week (every two days) or
 * on none of them (a fortnightly block, in the off week), so this returns a
 * list rather than a date.
 */
function datesFor(slot: GridSlotInput, dates: string[], opts: BuildEventsOptions): Date[] {
	const rule = parseRecurrence(slot.recurrence);
	return dates
		.filter((date) => !opts.moved?.has(occurrenceKey(slot.id, date)))
		.map(parseLocalDate)
		.filter((date) => occursOn(rule, date, slot.weekday));
}

export function buildSlotEvents(
	slots: GridSlotInput[],
	mondayStr: string,
	categories: GridCategory[],
	opts: BuildEventsOptions = {}
): Calendar.EventInput[] {
	const monday = parseLocalDate(mondayStr);
	const week = Array.from({ length: 7 }, (_, i) =>
		localDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))
	);
	return buildSlotEventsForDates(slots, week, categories, opts);
}

/**
 * Repeating blocks across a stretch of dates — a week, a month.
 *
 * Date-driven rather than week-driven: every date the window shows is offered
 * to every block's own rule, which is the only way "every three days" can land
 * where it lands. Event ids repeat across dates, which is fine and always was:
 * the id names the block and the occurrence is its date.
 */
export function buildSlotEventsForDates(
	slots: GridSlotInput[],
	dates: string[],
	categories: GridCategory[],
	opts: BuildEventsOptions = {}
): Calendar.EventInput[] {
	return slots.flatMap((slot) =>
		datesFor(slot, dates, opts).map((date) => slotToEvent(slot, date, categories, opts))
	);
}

export function buildExceptionalEvents(
	exceptionals: GridExceptionalInput[],
	categories: GridCategory[]
): Calendar.EventInput[] {
	return exceptionals.map((e) => exceptionalToEvent(e, categories));
}

export function placementFromDates(start: Date, end: Date): SlotPlacement {
	const durationMinutes = Math.max(15, Math.round((end.getTime() - start.getTime()) / 60_000));
	return {
		weekday: dateToWeekday(start),
		startTime: formatClock(start),
		durationMinutes
	};
}

export function formatGridDuration(minutes: number): string {
	const h = Math.floor(minutes / 60);
	const m = minutes % 60;
	if (h === 0) return `${m}min`;
	if (m === 0) return `${h}h`;
	return `${h}h ${m}min`;
}

interface GridEventLike {
	// event-calendar types this as Content (string | {html} | {domNodes}); our events
	// always use plain strings, so it is narrowed at read time.
	title?: unknown;
	start: Date;
	end: Date;
	extendedProps?: Record<string, unknown>;
}

// Whether a block rendered at `slotHeight` is tall enough to show its title.
export function eventFitsText(event: GridEventLike, slotHeight: number): boolean {
	return eventHeightPx(event, slotHeight) >= GRID_MIN_TEXT_PX;
}

/** …or tall enough for it in the smaller type, at least. */
export function eventFitsSmallText(event: GridEventLike, slotHeight: number): boolean {
	return eventHeightPx(event, slotHeight) >= GRID_MIN_SMALL_TEXT_PX;
}

/** …and tall enough for the time on a second line under it. */
export function eventFitsTime(event: GridEventLike, slotHeight: number): boolean {
	return eventHeightPx(event, slotHeight) >= GRID_MIN_TIME_PX;
}

function eventHeightPx(event: GridEventLike, slotHeight: number): number {
	const minutes = (event.end.getTime() - event.start.getTime()) / 60_000;
	return (minutes / GRID_SLOT_MINUTES) * slotHeight;
}

/** For a title going into an innerHTML. */
function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

/** `09:00 – 12:00`, in the same 24-hour reading as the gutter beside it. */
function clockRange(event: GridEventLike, hour12 = false, locale?: string): string {
	// A task with an hour has a start and no end: its hour is drawn as one, but
	// saying "10:00 – 11:00" would claim an end nobody gave it.
	if (event.extendedProps?.kind === 'task') {
		return hour12
			? new Intl.DateTimeFormat(locale, {
					hour: 'numeric',
					minute: '2-digit',
					hour12: true
				}).format(event.start)
			: formatClock(event.start);
	}
	if (!hour12) return `${formatClock(event.start)}\u2009\u2013\u2009${formatClock(event.end)}`;
	/*
	 * On a twelve-hour clock the half of the day is said once, at the end,
	 * unless the block crosses noon or midnight: "7:30 – 8:15 AM".
	 */
	const part = (d: Date) =>
		new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', hour12: true })
			.formatToParts(d)
			.reduce(
				(acc, p) => {
					if (p.type === 'dayPeriod') acc.period = p.value;
					else acc.clock += p.value;
					return acc;
				},
				{ clock: '', period: '' }
			);
	const a = part(event.start);
	const b = part(event.end);
	const from = a.period === b.period ? a.clock.trim() : `${a.clock.trim()} ${a.period}`;
	return `${from}\u2009\u2013\u2009${b.clock.trim()} ${b.period}`;
}

export interface GridEventDetail {
	title: string;
	timeText: string;
	durationText: string;
	categoryName: string | null;
	label: string | null;
	state: string | null;
	/** How often it comes back, when that is not simply every week. */
	repeats: string | null;
	/** The notebook it is filed under, or null. */
	notebookTitle: string | null;
	/** A reminder's whole message, as markdown — it has no title to stand for it. */
	message: string | null;
}

// Everything a block knows about itself, for the hover card — the way to read a slot
// that is too short to render its own title.
/** What a block with no title of its own is called. */
export const UNTITLED_BLOCK: PlainKey = 'tasks.plan.untitledBlock';

export function describeGridEvent(
	event: GridEventLike,
	t: Translate,
	clock: { hour12?: boolean; locale?: string } = {}
): GridEventDetail {
	const props = event.extendedProps ?? {};
	const title = typeof event.title === 'string' && event.title ? event.title : t(UNTITLED_BLOCK);
	const rawLabel = typeof props.label === 'string' ? props.label.trim() : '';
	const rawCategory = typeof props.categoryName === 'string' ? props.categoryName.trim() : '';
	const minutes = Math.max(0, Math.round((event.end.getTime() - event.start.getTime()) / 60_000));

	let state: string | null = null;
	if (props.kind === 'exceptional') state = t('app.oneOff');
	// "Skipped", not "skipped this week": a block that comes back every two days
	// has four occurrences in a week and only one of them was skipped.
	else if (props.suppressed) state = t('tasks.plan.stateSkipped');
	else if (props.active === false) state = t('tasks.plan.stateInactive');

	// A fortnightly block and a weekly one are the same rectangle, so the only
	// place the difference can be read is here. Weekly says nothing, because
	// every block being labelled "every Tuesday" is noise on the common case.
	const rule = parseRecurrence(typeof props.recurrence === 'string' ? props.recurrence : null);
	const repeats =
		props.kind === 'slot' && rule.kind !== 'weekly'
			? describeRecurrence(rule, (event.start.getDay() + 6) % 7, t)
			: null;

	// A reminder is a moment: when it rings, not a stretch of the day. So is a
	// task with an hour: its end is the one thing nobody said.
	const reminder = props.kind === 'reminder' || props.kind === 'task';
	return {
		title,
		timeText: reminder
			? formatClock(event.start)
			: clock.hour12
				? clockRange(event, true, clock.locale)
				: `${formatClock(event.start)} – ${formatClock(event.end)}`,
		durationText: reminder ? '' : formatGridDuration(minutes),
		categoryName: rawCategory || null,
		label: rawLabel && rawLabel !== title ? rawLabel : null,
		state,
		repeats,
		notebookTitle:
			typeof props.notebookTitle === 'string' && props.notebookTitle ? props.notebookTitle : null,
		message: reminder && typeof props.message === 'string' ? props.message : null
	};
}

/**
 * Grid options for the seven days starting at `fromStr`.
 *
 * `duration: { days: 7 }` rather than `{ weeks: 1 }` on purpose: a week-shaped
 * duration snaps the range back to `firstDay`, which would put already-elapsed
 * days on the left of a plan you can only act on going forward. Seven plain days
 * keeps the window anchored wherever the caller puts it.
 */
/**
 * How many days the grid shows at once.
 *
 * Seven columns need roughly 90px each before the titles turn into single
 * truncated words, so a phone gets one day rather than a squashed week. This is
 * the same grid with the same interactions — a day column at full width is
 * usable with a thumb, where a 50px one is not.
 */
export const GRID_DAYS_DESKTOP = 7;
export const GRID_DAYS_MOBILE = 1;

export function baseGridOptions(
	fromStr: string,
	opts: {
		slotHeight?: number;
		days?: number;
		month?: boolean;
		minTime?: string;
		maxTime?: string;
		/** A phone: the column headers get one letter rather than three. */
		narrow?: boolean;
		/**
		 * Today, in the account's own zone, as `YYYY-MM-DD`.
		 *
		 * The grid can be walked backwards now, so it has to be able to say
		 * which of the columns it is drawing have already happened.
		 */
		today?: string;
		/**
		 * What became of one occurrence, for a day that has been.
		 *
		 * `null` for a day still ahead, and for a block that has no occurrence
		 * on that date at all. The grid draws the plan; this is the only place
		 * it says anything about what was actually done.
		 */
		markOf?: (kind: string, refId: number, date: string) => 'done' | 'undone' | null;
		/** The account's own language, for the day headers a locale changes. */
		locale?: string;
		/**
		 * Whether this account reads a 12-hour clock.
		 *
		 * FullCalendar takes its own format objects rather than asking `Intl`,
		 * so the answer has to be handed in — `$lib/when` is where it comes
		 * from, and passing it keeps the grid agreeing with every other time
		 * in the app rather than with a literal written here.
		 */
		twelveHour?: boolean;
		/**
		 * The notebook glyph's path, for the line a filed block carries.
		 * Handed in because the icon set lives in a component, and this module
		 * is plain TypeScript the tests import on their own.
		 */
		notebookGlyph?: string;
		/** The alarm glyph's path, which a reminder wears before its words. */
		alarmGlyph?: string;
		/**
		 * What the corner mark is called, as a control: tick it, untick it —
		 * naming the block, since a week of them each carries one.
		 */
		markLabels?: { done: (title: string) => string; undone: (title: string) => string };
		/** The first column of a month, Sunday-based as the library counts. */
		firstDay?: number;
		/**
		 * Whether anything on show lasts all day — a bill due, a holiday from a
		 * subscribed calendar. The time grid draws those only in its all-day
		 * row, so the row is there when they are and costs nothing when not.
		 */
		allDay?: boolean;
		/** What that row is called, in the reader's language. */
		allDayLabel?: string;
	} = {}
): Calendar.Options {
	const slotHeight = opts.slotHeight ?? GRID_ZOOM_LEVELS[GRID_DEFAULT_ZOOM_INDEX];
	const days = opts.days ?? GRID_DAYS_DESKTOP;
	const minTime = opts.minTime ?? GRID_MIN_TIME;
	const maxTime = opts.maxTime ?? GRID_MAX_TIME;

	// A month is a different question: not "when today" but "how does this month
	// look". Times stop mattering, so it is a day grid rather than a time grid.
	const month = opts.month === true;
	const narrow = opts.narrow === true;
	const today = opts.today ?? '';
	const markOf = opts.markOf;
	const locale = opts.locale;
	const hour12 = opts.twelveHour ?? false;
	const notebookGlyph = opts.notebookGlyph ?? '';
	const alarmGlyph = opts.alarmGlyph ?? '';

	/** A reminder's words behind its alarm, the one way it differs from a block. */
	const reminderHtml = (info: { event: GridEventLike }) => {
		const glyph = alarmGlyph
			? `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${alarmGlyph}"/></svg>`
			: '';
		return {
			html: `<span class="ec-event-reminder">${glyph}<span class="ec-event-title">${escapeHtml(String(info.event.title ?? ''))}</span></span>`
		};
	};
	const isReminder = (info: { event: GridEventLike }) =>
		(info.event.extendedProps as { kind?: unknown } | undefined)?.kind === 'reminder';

	/** The notebook line under the time, when the block is filed under one. */
	const notebookHtml = (info: { event: GridEventLike }) => {
		const title = (info.event.extendedProps as { notebookTitle?: unknown } | undefined)
			?.notebookTitle;
		if (typeof title !== 'string' || !title) return '';
		const glyph = notebookGlyph
			? `<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${notebookGlyph}"/></svg>`
			: '';
		return `<span class="ec-event-notebook">${glyph}<span>${escapeHtml(title)}</span></span>`;
	};

	/** A block's own date, in the same `YYYY-MM-DD` the server speaks. */
	const dateOf = localDay;

	/**
	 * The corner mark: a tick for done, an empty box for not.
	 *
	 * Only where there is an answer — a day that has happened, and an
	 * occurrence that exists. A box on every block of next week would be a
	 * hundred unticked boxes for things nobody has had the chance to do.
	 */
	const markHtml = (info: { event: GridEventLike }) => {
		if (!markOf) return '';
		const props = (info.event.extendedProps ?? {}) as { kind?: string; refId?: number };
		if (!props.kind || typeof props.refId !== 'number') return '';
		const mark = markOf(props.kind, props.refId, dateOf(info.event.start));
		if (!mark) return '';
		const title = typeof info.event.title === 'string' ? info.event.title : '';
		const said = escapeHtml(
			(mark === 'done' ? opts.markLabels?.done(title) : opts.markLabels?.undone(title)) ?? ''
		);
		return `<span class="ec-event-mark ec-event-mark--${mark}" role="button" title="${said}" aria-label="${said}">${
			mark === 'done' ? '✓' : '☐'
		}</span>`;
	};

	/*
	 * Every key is present in both shapes, always.
	 *
	 * The calendar diffs the options object it is handed against the last one
	 * and applies what changed — so a key that is merely *absent* keeps whatever
	 * it was set to before. Returning a month object without `duration` left the
	 * week's `{ days: 7 }` in place, and switching to Month gave a day grid one
	 * week wide until the page was reloaded.
	 */
	return {
		view: month ? 'dayGridMonth' : days === 1 ? 'timeGridDay' : 'timeGridWeek',
		// What the month view would set for itself; stated here so it survives
		// arriving from the week.
		duration: month ? { months: 1 } : { days },
		// A string, not a `Date`: under an explicit `timeZone` a `Date` is shifted.
		date: fromStr,
		// The account's own first day, in the library's count (Sunday is 0).
		firstDay: ((opts.firstDay ?? 1) % 7) as Calendar.dayOfWeek,
		height: '100%',
		headerToolbar: { start: '', center: '', end: '' },
		eventTimeFormat: { hour: hour12 ? 'numeric' : '2-digit', minute: '2-digit', hour12 },
		// A month cell is one line tall whatever the zoom, so it stacks and then
		// says "+2 more" instead of measuring.
		dayMaxEvents: month,
		allDaySlot: !month && opts.allDay === true,
		...(opts.allDayLabel ? { allDayContent: opts.allDayLabel } : {}),
		slotMinTime: minTime,
		slotMaxTime: maxTime,
		slotDuration: GRID_SLOT_DURATION,
		snapDuration: GRID_SNAP_DURATION,
		slotHeight,
		scrollTime: minTime,
		/*
		 * The phone: press and drag out an hour.
		 *
		 * A touch has to be held before it counts as dragging out a block
		 * rather than scrolling the week, and the library waits a full second
		 * for it. By then the drag is over — so pressing and pulling down gave
		 * a fixed half hour and a form, every time, and there was no way to say
		 * how long the thing was with the gesture. A fifth of a second is
		 * longer than a tap and short enough that the block follows the finger
		 * from the start.
		 */
		selectLongPressDelay: 200,
		nowIndicator: !month,
		// Whatever clock the account reads, matching every other time in the
		// app. 24-hour is also narrower, which is what lets the hour gutter
		// shrink on a phone — a 12-hour gutter needs the extra room and gets it.
		// "7 AM" on a twelve-hour clock and "07:00" on a twenty-four: the
		// narrowest honest label either way, since the gutter is on every row.
		slotLabelFormat: hour12
			? { hour: 'numeric', hour12: true }
			: { hour: '2-digit', minute: '2-digit', hour12: false },
		/*
		 * A month cell says what, not when.
		 *
		 * The calendar prefixes every day-grid event with its start time, which is
		 * a third of the width of a narrow cell spent on something the order
		 * already tells you. Dropping it is most of what makes a month readable.
		 */
		/*
		 * What a block says about itself.
		 *
		 * It used to say only its name, and a name is not the question somebody
		 * has when they look at a grid — the position says roughly when, and
		 * "roughly" is exactly why the eye goes back for a second look at
		 * anything not starting on an hour line. So the time goes under the
		 * title wherever there is room for a second line, in the same 24-hour
		 * reading as the gutter.
		 *
		 * Three tiers by height: name and time, name alone, nothing. The last is
		 * not a failure — a fifteen-minute block at the tightest zoom is eight
		 * pixels tall, and a clipped word in it is worse than a clean bar you
		 * can hover.
		 */
		// An all-day one has no hours to give, so it is its title alone, as in
		// the month — otherwise it reads "12:00 – 12:00 AM".
		eventContent: month
			? (info) => (isReminder(info) ? reminderHtml(info) : info.event.title)
			: (info) => {
					if (isReminder(info)) return reminderHtml(info);
					if (info.event.allDay) return info.event.title;
					const mark = markHtml(info as { event: GridEventLike });
					const title = escapeHtml(String(info.event.title ?? ''));
					if (!eventFitsText(info.event, slotHeight)) {
						if (!eventFitsSmallText(info.event, slotHeight)) return mark ? { html: mark } : '';
						return { html: `<span class="ec-event-title">${title}</span>${mark}` };
					}
					if (!eventFitsTime(info.event, slotHeight)) {
						// The plain string when there is nothing to add to it: that is
						// what the calendar draws with the least ceremony.
						return mark ? { html: `<span class="ec-event-title">${title}</span>${mark}` } : title;
					}
					return {
						html:
							`<span class="ec-event-title">${title}</span>` +
							`<span class="ec-event-time">${escapeHtml(clockRange(info.event, hour12, locale))}</span>` +
							notebookHtml(info as { event: GridEventLike }) +
							mark
					};
				},
		/*
		 * A day that has already happened is drawn quieter than one that has not.
		 *
		 * The library has no class for "past", and the app can now walk the grid
		 * backwards — so the wash is a element the day cell draws for itself.
		 * Today is not past: it is the day being lived.
		 */
		dayCellContent: today
			? (info: { date: Date }) => {
					// The wash AND, in the month alone, the number: this content
					// replaces the library's default day number, so leaving the
					// number out is how the month lost its dates — and putting it
					// in unconditionally is how the week and the day grew one they
					// never had. Their headers already say the date.
					const wash = dateOf(info.date) < today ? '<span class="og-past"></span>' : '';
					if (month) return { html: wash + String(info.date.getDate()) };
					return wash ? { html: wash } : '';
				}
			: undefined,
		/*
		 * A week of columns on a phone has about fifty pixels each, and "Wed" does
		 * not fit — the header read "31 M…", "2 W…", which is neither the date nor
		 * the day. `weekday: 'narrow'` is the single letter every locale defines
		 * for exactly this.
		 *
		 * Two explicit lines rather than one string left to wrap where it likes:
		 * "31 M" wraps after the number and "1 T" does not, so a week containing a
		 * month boundary had some columns one line tall and some two, and the
		 * whole row sat at different heights. The break is decided here and the
		 * CSS honours it (`white-space: pre-line`).
		 */
		/*
		 * The library formats its own headers, so it needs its own locale.
		 *
		 * `dayHeaderFormat` below is an options object, and the calendar hands
		 * that to `Intl` with whatever locale it was configured with — which
		 * was none, so every day name came out English while the rest of the
		 * screen was Portuguese. The narrow case never showed it, because that
		 * one is a function and was already formatting with ours.
		 */
		locale,
		dayHeaderFormat: month
			? (date: Date) => weekdayShort(date, locale)
			: days === 1
				? { weekday: 'long', day: 'numeric', month: 'short' }
				: narrow
					? (date: Date) =>
							`${date.getDate()}\n${date.toLocaleDateString(locale, { weekday: 'narrow' })}`
					: (date: Date) => `${weekdayShort(date, locale)} ${date.getDate()}`
	};
}

/**
 * A weekday's short name, without the full stop some languages put on it.
 *
 * `weekday: 'short'` gives "dom." and "seg." in Portuguese — an abbreviation
 * mark that is correct prose and wrong in a column header, where the width is
 * three characters and the reader already knows it is short. English has none
 * of them, which is why this only shows up once the grid speaks anything else.
 */
function weekdayShort(date: Date, locale: string | undefined): string {
	return date.toLocaleDateString(locale, { weekday: 'short' }).replace(/\.+$/, '');
}

/** 'HH:MM' or 'HH:MM:SS' as minutes past midnight. */
export function timeToMinutes(time: string): number {
	const [h, m] = time.split(':').map(Number);
	return h * 60 + (m || 0);
}

/** A time moved back to the start of the `step` it falls in: 16:45 by an hour is 16:00. */
export function snapTimeDown(time: string, step: string): string {
	const size = timeToMinutes(step);
	return minutesToTime(Math.floor(timeToMinutes(time) / size) * size);
}

/** What a block is drawn from, for the blocks a new one can follow on from. */
const CHAINABLE_KINDS = new Set(['slot', 'exceptional', 'subscribed', 'task']);

/**
 * Where a block tapped into being starts.
 *
 * On the hour the finger landed in — unless something that day ends between
 * that hour and the finger, in which case where it ends: a tap just under
 * a block that finishes at 10:30 means "and then", and the hour would have
 * started the new one at 10:00, overlapping it. The latest such end wins,
 * which is the one nearest the finger.
 */
export function tapStart(
	tapped: string,
	step: string,
	date: string,
	events: { start?: unknown; end?: unknown; allDay?: boolean; extendedProps?: unknown }[]
): string {
	const snapped = snapTimeDown(tapped, step);
	const from = timeToMinutes(snapped);
	const to = timeToMinutes(tapped);
	let best = from;
	for (const event of events) {
		const kind = (event.extendedProps as { kind?: string } | undefined)?.kind;
		if (event.allDay || !kind || !CHAINABLE_KINDS.has(kind)) continue;
		if (!(event.end instanceof Date) || localDay(event.end) !== date) continue;
		const end = timeToMinutes(formatClock(event.end));
		if (end > best && end <= to) best = end;
	}
	return minutesToTime(best);
}

/** Minutes past midnight as 'HH:MM', clamped to a real time of day. */
export function minutesToTime(minutes: number): string {
	const clamped = Math.min(Math.max(minutes, 0), 23 * 60 + 59);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${pad(Math.floor(clamped / 60))}:${pad(clamped % 60)}`;
}

/**
 * Tasks put on a day without a time, as all-day events on the grid.
 *
 * A task given a day but no time used to show only in the strip beside the
 * grid, and only for today or a day already gone — so next Thursday's errand
 * was nowhere on next Thursday. It sits in the all-day row now, in its
 * category's colour, struck through once done; pressing it opens the task.
 */
export function buildTaskDayEvents(
	todos: {
		id: number;
		title: string;
		scheduledDate: string;
		scheduledTime?: string | null;
		done: boolean;
		color: string | null;
	}[]
): Calendar.EventInput[] {
	return todos.map((todo) =>
		todo.scheduledTime
			? timedTaskEvent({ ...todo, scheduledTime: todo.scheduledTime })
			: {
					id: `task:${todo.id}`,
					start: parseLocalDate(todo.scheduledDate),
					end: new Date(parseLocalDate(todo.scheduledDate).getTime() + 86400000),
					allDay: true,
					title: todo.title,
					backgroundColor: 'transparent',
					textColor: todo.done ? '#6b7280' : (todo.color ?? '#475569'),
					borderColor: todo.done ? '#9ca3af' : (todo.color ?? '#94a3b8'),
					editable: false,
					startEditable: false,
					durationEditable: false,
					classNames: [
						'og-event',
						'og-event--task-day',
						...(todo.done ? ['og-event--bill-paid'] : [])
					],
					extendedProps: { kind: 'task', refId: todo.id }
				}
	);
}

/**
 * How long a task with an hour and no length is drawn: an hour, fading out.
 *
 * Where it ends is the one thing nobody said, so the bottom of it is a
 * gradient rather than an edge (`.og-event--task-timed`). Giving it a length
 * makes it a block, which ends where it says.
 */
export const TIMED_TASK_MINUTES = 60;

/** A task given an hour: at that hour, in its category's colour, still a task. */
function timedTaskEvent(todo: {
	id: number;
	title: string;
	scheduledDate: string;
	scheduledTime: string;
	done: boolean;
	color: string | null;
}): Calendar.EventInput {
	const start = combineDateAndClock(parseLocalDate(todo.scheduledDate), todo.scheduledTime);
	return {
		id: `task:${todo.id}`,
		start,
		end: new Date(start.getTime() + TIMED_TASK_MINUTES * 60_000),
		title: todo.title,
		styles: [blockHue(todo.color ?? CATEGORY_FALLBACK_COLOR)],
		editable: false,
		startEditable: false,
		durationEditable: false,
		classNames: ['og-event', 'og-event--task-timed', ...(todo.done ? ['og-event--bill-paid'] : [])],
		extendedProps: { kind: 'task', refId: todo.id }
	};
}

/**
 * Bills that want paying, as all-day events on the grid.
 *
 * Drawn from the bills themselves rather than from tasks: a bill that spawned
 * a task would be two rows somebody has to keep in step, and the day they
 * disagree the money is wrong. An unpaid one wears the finance accent; a paid
 * one goes quiet and struck through, so a week reads as "what is left".
 */
export function buildBillEvents(
	dues: {
		billId: number;
		name: string;
		date: string;
		dueDate: string;
		period: string;
		paid: boolean;
	}[],
	accent: string
): Calendar.EventInput[] {
	return dues.map((due) => ({
		id: `bill:${due.billId}:${due.period}`,
		start: parseLocalDate(due.date),
		// All-day events still need an end; one day wide.
		end: new Date(parseLocalDate(due.date).getTime() + 86400000),
		allDay: true,
		title: due.paid ? `${due.name} — paid` : `Pay ${due.name}`,
		backgroundColor: 'transparent',
		textColor: due.paid ? '#6b7280' : accent,
		borderColor: due.paid ? '#9ca3af' : accent,
		editable: false,
		startEditable: false,
		durationEditable: false,
		classNames: ['og-event', 'og-event--bill', ...(due.paid ? ['og-event--bill-paid'] : [])],
		extendedProps: {
			kind: 'bill',
			billId: due.billId,
			period: due.period,
			dueDate: due.dueDate,
			paid: due.paid
		}
	}));
}

/** How tall a reminder stands on the grid: a moment, drawn tall enough to read. */
export const REMINDER_GRID_MINUTES = 30;
/** How much of a reminder's message is its label — about a short task title. */
export const REMINDER_LABEL_CHARS = 24;

/** A reminder's message, cut to a label: its words on one line, ended with "…" when longer. */
export function reminderLabel(message: string): string {
	const words = titleLine(message);
	return words.length > REMINDER_LABEL_CHARS
		? `${words.slice(0, REMINDER_LABEL_CHARS - 1).trimEnd()}…`
		: words;
}

/**
 * Reminders, where they ring.
 *
 * Outlined like a subscribed meeting and unmovable here — it is changed on the
 * reminders page, which knows about its sound — with an alarm before its words.
 * It has no title, so its label is the start of its message; the whole of it
 * is the hover card's.
 */
export function buildReminderEvents(
	reminders: { id: number; remindAt: string; message: string }[],
	accent: string
): Calendar.EventInput[] {
	return reminders.map((reminder) => {
		// A wall clock with no zone, read as the screen's own — as the blocks are.
		const start = new Date(reminder.remindAt);
		return {
			id: `reminder:${reminder.id}`,
			start,
			end: new Date(start.getTime() + REMINDER_GRID_MINUTES * 60_000),
			title: reminderLabel(reminder.message),
			backgroundColor: 'transparent',
			textColor: accent,
			borderColor: accent,
			editable: false,
			startEditable: false,
			durationEditable: false,
			classNames: ['og-event', 'og-event--reminder'],
			extendedProps: { kind: 'reminder', refId: reminder.id, message: reminder.message }
		};
	});
}

/**
 * The address that asks for the plan as a list of its days rather than the
 * calendar: `?as=list`. Absent, it is the calendar.
 */
export const LIST_PARAM = 'as';
export const LIST_VALUE = 'list';
