/**
 * A person's own settings, kept in their rows.
 *
 * Everything here is one account reading and writing `user_settings`, which
 * is why it can run on any instance — the server, or the device itself. What
 * the *deployment* is (self-hosted, staging, local) stays in
 * `$lib/server/settings.ts`, because a browser has no environment to ask.
 */
import { and, eq } from 'drizzle-orm';

import { db } from '$lib/db/index.js';
import { userSettings } from '$lib/db/schema.js';
import { STYLES, isStyle, type Style } from '../style.js';
import { THEMES, type Theme } from '../theme.js';
import { DEFAULT_CURRENCY, isCurrency, type Currency } from '../money.js';
import { isHideableSection, type HideableSection } from '../sections.js';
import { isClock, type Clock } from '../when.js';
import { isLocale, type Locale } from '../i18n/locales.js';
import { SECTIONS } from '../colors.js';
import { isHexColor } from '../nav-order.js';
import { DEFAULT_NOTE_VIEW, isNoteView, type NoteView } from '../note-view.js';
import { ValidationError } from './errors.js';
import {
	CAPTURE_SETTINGS_KEY,
	parseCaptureSettings,
	serialiseCaptureSettings,
	type CaptureSettings
} from '../capture-settings.js';

/**
 * How long an account's settings are kept once read, in milliseconds.
 *
 * A page asks for two dozen of them — the theme, the week, the hours, the
 * currency, each through its own getter — and each was a query of its own,
 * on every request. Now the first one reads them all and the rest are
 * answered from that. Writes through this module clear it at once; the
 * window only bounds how stale a write from somewhere else can look.
 */
export const SETTINGS_KEPT_MS = 1000;
const kept = new Map<string, { at: number; values: Map<string, string> }>();

function settingsOf(userId: string): Map<string, string> {
	const now = performance.now();
	const held = kept.get(userId);
	if (held && now - held.at < SETTINGS_KEPT_MS) return held.values;
	const values = new Map(
		db
			.select({ key: userSettings.key, value: userSettings.value })
			.from(userSettings)
			.where(eq(userSettings.userId, userId))
			.all()
			.map((row) => [row.key, row.value])
	);
	kept.set(userId, { at: now, values });
	return values;
}

/** An account's settings were written around this module: read them afresh. */
export function forgetUserSettings(userId: string): void {
	kept.delete(userId);
}

export function getUserSetting(userId: string, key: string): string | null {
	return settingsOf(userId).get(key) ?? null;
}

export function setUserSetting(userId: string, key: string, value: string): void {
	forgetUserSettings(userId);
	const existing = db
		.select()
		.from(userSettings)
		.where(and(eq(userSettings.userId, userId), eq(userSettings.key, key)))
		.get();

	if (existing) {
		db.update(userSettings)
			.set({ value })
			.where(and(eq(userSettings.userId, userId), eq(userSettings.key, key)))
			.run();
	} else {
		db.insert(userSettings).values({ userId, key, value }).run();
	}
}

// --- Theme -------------------------------------------------------------------

export { THEMES };
export type { Theme };

export const THEME_KEY = 'ui.theme';
export const DEFAULT_THEME: Theme = 'system';

export function isTheme(value: string | null | undefined): value is Theme {
	return !!value && (THEMES as readonly string[]).includes(value);
}

/**
 * The user's stored theme, or `system` if they have never chosen one.
 *
 * `system` is resolved in CSS from `prefers-color-scheme`, not here — the
 * server has no way to know what the device is set to, and guessing would make
 * the first paint wrong for half of visitors.
 */
export function getTheme(userId: string): Theme {
	const stored = getUserSetting(userId, THEME_KEY);
	return isTheme(stored) ? stored : DEFAULT_THEME;
}

export function setTheme(userId: string, theme: Theme): void {
	setUserSetting(userId, THEME_KEY, theme);
}

// --- Finance money view -------------------------------------------------------

export const FINANCE_MONEY_VIEW_KEY = 'finance.moneyView';
export type MoneyView = 'all' | 'mine';

export function isMoneyView(value: string | null | undefined): value is MoneyView {
	return value === 'all' || value === 'mine';
}

/**
 * Whether the money picture shows every account balance, including money held
 * for somebody else, or only the part that is the reader's. The default is
 * `all` so an existing picture does not change under a person who never chose;
 * the money screen offers the switch and stores the answer.
 */
export function getMoneyView(userId: string): MoneyView {
	const stored = getUserSetting(userId, FINANCE_MONEY_VIEW_KEY);
	return isMoneyView(stored) ? stored : 'all';
}

export function setMoneyView(userId: string, view: MoneyView): void {
	setUserSetting(userId, FINANCE_MONEY_VIEW_KEY, view);
}

// --- Language -----------------------------------------------------------------

export const LOCALE_KEY = 'ui.locale';

/**
 * The language this account reads the app in.
 *
 * Null rather than a default when nothing has been chosen, because "no answer"
 * and "English" are different states and only the caller knows which fallback
 * belongs where: a page falls back to what the browser asked for, an email
 * falls back to the instance's own language, and neither can be decided here.
 *
 * An unknown tag reads as no answer. A language that is removed from the app
 * therefore lets everyone who chose it fall back cleanly instead of rendering
 * a screen of keys.
 */
export function getLocale(userId: string): Locale | null {
	const stored = getUserSetting(userId, LOCALE_KEY);
	return isLocale(stored) ? stored : null;
}

export function setLocale(userId: string, locale: Locale): void {
	setUserSetting(userId, LOCALE_KEY, locale);
}

// --- The clock ----------------------------------------------------------------

export const CLOCK_KEY = 'ui.clock';

/**
 * Whether this account reads a 12- or a 24-hour clock.
 *
 * `auto` — the default, and what almost everybody should be on — asks the
 * language: English says four in the afternoon, Portuguese and German say
 * sixteen. It is a setting because the language is a good guess about a person
 * and not a statement about them: plenty of people read English and think in
 * 24, and the app has no business arguing.
 */
export function getClock(userId: string): Clock {
	const stored = getUserSetting(userId, CLOCK_KEY);
	return isClock(stored) ? stored : 'auto';
}

export function setClock(userId: string, clock: Clock): void {
	setUserSetting(userId, CLOCK_KEY, clock);
}

// --- Hidden sections ----------------------------------------------------------

export const HIDDEN_SECTIONS_KEY = 'ui.hiddenSections';

/**
 * The sections this account has put away — out of every menu, still there at
 * their URLs. Stored as a JSON array; unknown ids are dropped on read, so a
 * section that stops existing disappears from the setting by itself.
 */
export function getHiddenSections(userId: string): HideableSection[] {
	const stored = getUserSetting(userId, HIDDEN_SECTIONS_KEY);
	if (!stored) return [];
	try {
		const parsed: unknown = JSON.parse(stored);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(v): v is HideableSection => typeof v === 'string' && isHideableSection(v)
		);
	} catch {
		return [];
	}
}

export function setHiddenSections(userId: string, hidden: HideableSection[]): void {
	setUserSetting(userId, HIDDEN_SECTIONS_KEY, JSON.stringify([...new Set(hidden)]));
}

// --- The tour ----------------------------------------------------------------

export const TUTORIAL_KEY = 'ui.tutorialSeen';

/**
 * Whether this account has been shown around.
 *
 * The tour runs unasked exactly once — on the first screen after first run —
 * and lives on a button in the corner from then on. One flag rather than one
 * per screen: being walked through the app is a thing that happens to a person,
 * not to a page, and an account that meets the same welcome on every new room
 * has been nagged rather than helped.
 *
 * The demo does not consult this. Every visitor there is somebody's first visit
 * and the account is shared with nobody, so the demo remembers a dismissal for
 * the length of the tab and forgets it afterwards.
 */
export function hasSeenTutorial(userId: string): boolean {
	return getUserSetting(userId, TUTORIAL_KEY) === 'true';
}

export function setTutorialSeen(userId: string, seen: boolean): void {
	setUserSetting(userId, TUTORIAL_KEY, seen ? 'true' : 'false');
}

// --- The menu: its order, and its colours ------------------------------------

export const NAV_ORDER_KEY = 'ui.navOrder';
export const SECTION_COLORS_KEY = 'ui.sectionColors';

/**
 * The order this account wants its rooms in, as a list of keys.
 *
 * Stored thin and validated on the way out rather than on the way in: what is
 * a room changes as the app grows, so a list that was valid when it was saved
 * can name something that no longer exists. `applyOrder` in `$lib/nav-order.ts`
 * is where a missing key is dropped and a new room is kept, and it is the only
 * place that decides either.
 */
export function getNavOrder(userId: string): string[] {
	const stored = getUserSetting(userId, NAV_ORDER_KEY);
	if (!stored) return [];
	try {
		const parsed: unknown = JSON.parse(stored);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(v): v is string => typeof v === 'string' && v.length > 0 && v.length < 64
		);
	} catch {
		return [];
	}
}

export function setNavOrder(userId: string, order: string[]): void {
	setUserSetting(userId, NAV_ORDER_KEY, JSON.stringify([...new Set(order)]));
}

/**
 * The colours this account has changed, keyed by section. The rest are the
 * app's own; `$lib/colors.ts` still holds those and is still the default.
 *
 * Only `#rrggbb` is stored and only `#rrggbb` is returned. A colour reaches a
 * `style` attribute, which is one of the very few settings that does, so it is
 * checked at both ends rather than trusted at either.
 */
export function getSectionColors(userId: string): Record<string, string> {
	const stored = getUserSetting(userId, SECTION_COLORS_KEY);
	if (!stored) return {};
	try {
		const parsed: unknown = JSON.parse(stored);
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
		return Object.fromEntries(
			Object.entries(parsed as Record<string, unknown>).filter(([, v]) => isHexColor(v))
		) as Record<string, string>;
	} catch {
		return {};
	}
}

export function setSectionColors(userId: string, colors: Record<string, string>): void {
	const clean = Object.fromEntries(
		Object.entries(colors).filter(([key, value]) => key in SECTIONS && isHexColor(value))
	);
	setUserSetting(userId, SECTION_COLORS_KEY, JSON.stringify(clean));
}

// --- Layout style ------------------------------------------------------------

export { STYLES };
export type { Style };

export const STYLE_KEY = 'ui.style';

/**
 * Playful, not sober.
 *
 * Sober was the default because it was the style the app was built in, which is
 * a reason about the past rather than about the person arriving. What a new
 * account should see is the version the front page just promised — colour on
 * the chrome, rooms that look like rooms — and somebody who finds it too much
 * has the switch in Settings. The severe one is the taste you acquire, not the
 * one you are handed.
 */
export const DEFAULT_STYLE: Style = 'playful';

export function getStyle(userId: string): Style {
	const stored = getUserSetting(userId, STYLE_KEY);
	return isStyle(stored) ? stored : DEFAULT_STYLE;
}

export function setStyle(userId: string, style: Style): void {
	setUserSetting(userId, STYLE_KEY, style);
}

// --- Week ---------------------------------------------------------------------

/**
 * Which day a user's week starts on, and which day the next week is generated.
 *
 * These used to live in the instance's config file, which meant one setting for
 * everyone on the server — a product bug as much as a security one. They are
 * per-user now.
 */
export const WEEK_FIRST_DAY_KEY = 'week.firstDay';
export const WEEK_GENERATE_DAY_KEY = 'week.generateDay';

export type WeekSettings = { firstDay: number; generateDay: number };

export const DEFAULT_WEEK: WeekSettings = { firstDay: 0, generateDay: 6 };

function weekday(raw: string | null, fallback: number): number {
	const n = Number(raw);
	return Number.isInteger(n) && n >= 0 && n <= 6 ? n : fallback;
}

export function getWeekSettings(userId: string): WeekSettings {
	return {
		firstDay: weekday(getUserSetting(userId, WEEK_FIRST_DAY_KEY), DEFAULT_WEEK.firstDay),
		generateDay: weekday(getUserSetting(userId, WEEK_GENERATE_DAY_KEY), DEFAULT_WEEK.generateDay)
	};
}

export function setWeekSettings(userId: string, week: WeekSettings): void {
	setUserSetting(
		userId,
		WEEK_FIRST_DAY_KEY,
		String(weekday(String(week.firstDay), DEFAULT_WEEK.firstDay))
	);
	setUserSetting(
		userId,
		WEEK_GENERATE_DAY_KEY,
		String(weekday(String(week.generateDay), DEFAULT_WEEK.generateDay))
	);
}

// --- Planner hours ---------------------------------------------------------------

/**
 * The stretch of the day the planner grid draws.
 *
 * Six in the morning to midnight is a reasonable default and a poor law: a
 * baker's day starts at four and a night shift ends after it. Stored as whole
 * hours, because the gridlines are hourly and a start of 06:20 would only ever
 * be a way to make the labels ugly.
 */
export const GRID_START_KEY = 'planner.grid_start_hour';
export const GRID_END_KEY = 'planner.grid_end_hour';

export type GridHours = { start: number; end: number };
export const DEFAULT_GRID_HOURS: GridHours = { start: 6, end: 24 };

function hour(raw: string | null, fallback: number, max: number): number {
	// Unset first, and explicitly: `Number(null)` is 0, not NaN, so an hour that
	// had never been stored read as midnight and passed every check below. An
	// account with a start hour and no end hour therefore had an end of zero,
	// which is not a day, and the whole pair was thrown away for the default.
	if (raw === null || raw.trim() === '') return fallback;

	const n = Number(raw);
	return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}

export function getGridHours(userId: string): GridHours {
	const start = hour(getUserSetting(userId, GRID_START_KEY), DEFAULT_GRID_HOURS.start, 23);
	const end = hour(getUserSetting(userId, GRID_END_KEY), DEFAULT_GRID_HOURS.end, 24);

	// A stored pair that does not make a day is not worth honouring; the grid
	// would render nothing at all and look broken rather than misconfigured.
	return end > start ? { start, end } : DEFAULT_GRID_HOURS;
}

export function setGridHours(userId: string, hours: GridHours): void {
	setUserSetting(userId, GRID_START_KEY, String(hours.start));
	setUserSetting(userId, GRID_END_KEY, String(hours.end));
}

// --- Currency -------------------------------------------------------------------

/**
 * The one currency prices are in.
 *
 * One per account rather than per item: a shopping list in three currencies is
 * a spreadsheet, and nobody has asked for that.
 */
export const CURRENCY_KEY = 'shopping.currency';

export function getCurrency(userId: string): Currency {
	const stored = getUserSetting(userId, CURRENCY_KEY);
	return isCurrency(stored) ? stored : DEFAULT_CURRENCY;
}

export function setCurrency(userId: string, currency: Currency): void {
	setUserSetting(userId, CURRENCY_KEY, currency);
}

// --- Timezone -----------------------------------------------------------------

/**
 * The user's IANA timezone, captured at first run from the browser.
 *
 * Civil dates — what "today" means, which day a habit was logged on — are
 * computed in this zone rather than the server's. Stored instants are still
 * server-local (S7); R07 finishes that half.
 */
export const TIMEZONE_KEY = 'user.timezone';

export function getTimezone(userId: string): string | null {
	const stored = getUserSetting(userId, TIMEZONE_KEY);
	if (!stored) return null;
	try {
		// A bad value would throw on every date format for the rest of the session.
		new Intl.DateTimeFormat('en-CA', { timeZone: stored });
		return stored;
	} catch {
		return null;
	}
}

export function setTimezone(userId: string, tz: string): void {
	setUserSetting(userId, TIMEZONE_KEY, tz);
}

// --- First run ------------------------------------------------------------------

export const ONBOARDED_KEY = 'onboarding.done';

export function isOnboarded(userId: string): boolean {
	return getUserSetting(userId, ONBOARDED_KEY) === 'true';
}

export function markOnboarded(userId: string): void {
	setUserSetting(userId, ONBOARDED_KEY, 'true');
}

// --- The width of a two-column screen's left panel ------------------------------

/**
 * How wide the left-hand panel of a split screen is, in rem.
 *
 * Somebody's own names are as long as they made them — "asf 1213 21321 a…" is
 * what a fixed column does to one of them — and no default fits everybody, so
 * the panel takes its width from a handle and remembers where it was left. The
 * space comes off whatever is beside it, which is the only place it can come
 * from; the bounds keep the panel from swallowing the room or vanishing.
 *
 * One set of bounds and one pair of functions for every screen that splits
 * this way, keyed by the screen: two screens with the same handle should not
 * disagree about how narrow it may go, and a third added later should not have
 * to decide.
 */
export const PANEL_WIDTH = { min: 13, max: 34, fallback: 17 } as const;

export const LOCATION_PANEL_WIDTH_KEY = 'inventory.location_panel_rem';
export const NOTEBOOK_PANEL_WIDTH_KEY = 'notebooks.list_panel_rem';
export const PEOPLE_PANEL_WIDTH_KEY = 'notebooks.people_panel_rem';

/**
 * Where the list of people starts, before anybody has dragged it.
 *
 * A person's row is a face, a name and a line about them beside two row
 * buttons; at the general default the line under the name wrapped into three.
 */
export const PEOPLE_PANEL_FALLBACK = 22;

/** Where this particular panel starts. See `PEOPLE_PANEL_FALLBACK`. */
export function panelWidthFallback(key: string): number {
	return key === PEOPLE_PANEL_WIDTH_KEY ? PEOPLE_PANEL_FALLBACK : PANEL_WIDTH.fallback;
}

/**
 * The narrowest the shelf of notebooks goes: one cover, and the padding round
 * it.
 *
 * The general floor is a floor for a list of names, where about thirteen rems
 * is as narrow as a name survives. A shelf is not a list of names — it is a
 * grid of covers 6.5rem wide — so its honest floor is one column of them, and
 * dragging it in stopped a long way short of that: one cover, then a band of
 * empty space too narrow to hold a second.
 *
 * Stated per panel rather than lowered for everyone, because a panel of
 * somebody's place names at this width is an ellipsis.
 */
export const NOTEBOOK_PANEL_MIN = 8;

/** The narrowest this particular panel goes. See `NOTEBOOK_PANEL_MIN`. */
export function panelWidthMin(key: string): number {
	return key === NOTEBOOK_PANEL_WIDTH_KEY ? NOTEBOOK_PANEL_MIN : PANEL_WIDTH.min;
}

export function getPanelWidth(userId: string, key: string): number {
	const raw = getUserSetting(userId, key);
	if (raw === null || raw.trim() === '') return panelWidthFallback(key);
	const rem = Number(raw);
	return Number.isFinite(rem) && rem >= panelWidthMin(key) && rem <= PANEL_WIDTH.max
		? rem
		: panelWidthFallback(key);
}

export function setPanelWidth(userId: string, key: string, rem: number): void {
	const held = Math.min(PANEL_WIDTH.max, Math.max(panelWidthMin(key), rem));
	setUserSetting(userId, key, String(Math.round(held * 10) / 10));
}

// --- What the chat inside the app may do ---------------------------------------

export const CHAT_MAY_DELETE_KEY = 'assistant.chatMayDelete';

/**
 * Whether the chat holds the `destructive` grant.
 *
 * Off until somebody says otherwise, the same default the key form ticks — an
 * assistant that can remove a person or a habit's history is a bad trade for
 * most people most of the time. Off is not "never": the grant exists, it is
 * theirs to give, and deciding it for them in a route would make the
 * permissions screen a lie in one place.
 */
export function getChatMayDelete(userId: string): boolean {
	return getUserSetting(userId, CHAT_MAY_DELETE_KEY) === 'true';
}

export function setChatMayDelete(userId: string, may: boolean): void {
	setUserSetting(userId, CHAT_MAY_DELETE_KEY, may ? 'true' : 'false');
}

// --- The capture wheel ---------------------------------------------------------

/**
 * Which wedges the capture wheel holds, in what order, and the notebook its
 * forms start in. Read leniently — see `$lib/capture-settings`; the notebook
 * is checked when it is written, and a form offered one that has since gone
 * simply does not find it among the notebooks it lists.
 */
export function getCaptureSettings(userId: string): CaptureSettings {
	return parseCaptureSettings(getUserSetting(userId, CAPTURE_SETTINGS_KEY));
}

export function setCaptureSettings(userId: string, settings: CaptureSettings): void {
	setUserSetting(userId, CAPTURE_SETTINGS_KEY, serialiseCaptureSettings(settings));
}

// --- Which parts of the notebook shelf are folded ------------------------------

/**
 * The parts of the shelf on `/notebooks` that can be folded away.
 *
 * Favourites are the same notebooks again, so somebody who reaches for them
 * by the star wants the rest out of the way, and somebody who never does wants
 * the star row gone. Per account rather than per device, so the page is drawn
 * folded by the server and nothing jumps when it loads.
 */
export const SHELF_SECTIONS = ['favourites', 'all'] as const;
export type ShelfSection = (typeof SHELF_SECTIONS)[number];
export const SHELF_FOLDED_KEY = 'notebooks.shelf_folded';

export function getFoldedShelves(userId: string): ShelfSection[] {
	try {
		const parsed: unknown = JSON.parse(getUserSetting(userId, SHELF_FOLDED_KEY) ?? '[]');
		return Array.isArray(parsed)
			? SHELF_SECTIONS.filter((one) => (parsed as unknown[]).includes(one))
			: [];
	} catch {
		return [];
	}
}

export function setShelfFolded(userId: string, section: unknown, folded: boolean): void {
	if (!SHELF_SECTIONS.includes(section as ShelfSection)) return;
	const others = getFoldedShelves(userId).filter((one) => one !== section);
	setUserSetting(userId, SHELF_FOLDED_KEY, JSON.stringify(folded ? [...others, section] : others));
}

// --- How a notebook's notes are laid out ---------------------------------------

/**
 * The notebooks this reader looks at as a grid of cards, as a JSON list of ids.
 *
 * Per notebook, because the answer depends on what is in it — a notebook of
 * short coloured notes reads as a board, one of long write-ups as a list — and
 * per reader, because in a shared notebook it is a way of looking rather than
 * a fact about the notebook. One key rather than one per notebook, holding
 * only the exceptions: the list is the default, and a notebook that was
 * deleted leaves an id here that nothing ever asks about.
 */
export const NOTE_GRID_KEY = 'notebooks.note_grid';

function gridNotebooks(userId: string): number[] {
	try {
		const parsed: unknown = JSON.parse(getUserSetting(userId, NOTE_GRID_KEY) ?? '[]');
		return Array.isArray(parsed) ? parsed.filter((id) => Number.isInteger(id) && id > 0) : [];
	} catch {
		return [];
	}
}

export function getNoteView(userId: string, notebookId: number | null): NoteView {
	if (notebookId === null) return DEFAULT_NOTE_VIEW;
	return gridNotebooks(userId).includes(notebookId) ? 'grid' : 'list';
}

export function setNoteView(userId: string, notebookId: unknown, view: unknown): void {
	const id = Number(notebookId);
	if (!Number.isInteger(id) || id <= 0)
		throw new ValidationError({ key: 'errors.notebooks.noNotebookChosen' });
	if (!isNoteView(view)) throw new ValidationError({ key: 'errors.notebooks.listOrCards' });
	const rest = gridNotebooks(userId).filter((one) => one !== id);
	setUserSetting(userId, NOTE_GRID_KEY, JSON.stringify(view === 'grid' ? [...rest, id] : rest));
}
