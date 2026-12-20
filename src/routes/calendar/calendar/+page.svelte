<script lang="ts">
	import PickOne from '$lib/components/PickOne.svelte';
	import ColorWell from '$lib/components/ColorWell.svelte';
	import Kbd from '$lib/components/Kbd.svelte';
	import Card from '$lib/components/Card.svelte';
	import ShowingCount from '$lib/components/ShowingCount.svelte';
	import SearchField from '$lib/components/SearchField.svelte';
	import RemindLead from '$lib/components/RemindLead.svelte';
	import { dayOf, momentOf, rangeOf, timeOf, wantsTwelveHour } from '$lib/when';
	import { useWhen } from '$lib/when-context.svelte';
	import NumberBox from '$lib/components/NumberBox.svelte';
	import DurationBox from '$lib/components/DurationBox.svelte';
	import PeriodNav from '$lib/components/PeriodNav.svelte';
	import Picker from '$lib/components/Picker.svelte';
	import FilterBar from '$lib/components/FilterBar.svelte';
	import RoomSurface from '$lib/components/RoomSurface.svelte';
	import { sliding } from '$lib/actions/sliding';
	import SortControl from '$lib/components/SortControl.svelte';
	import StripVerb from '$lib/components/StripVerb.svelte';
	import CategoryMark from '$lib/components/CategoryMark.svelte';
	import TickBox from '$lib/components/TickBox.svelte';
	import { listCursor } from '$lib/actions/list-cursor';
	import TagFilterControl from '$lib/components/TagFilter.svelte';
	import { NO_TAG_FILTER, isTagFiltering, passesTagFilter, type TagFilter } from '$lib/tag-filter';
	import { compareByPriority } from '$lib/ratings';
	import { setRoomAction } from '$lib/room-action.svelte';
	import { resolve } from '$app/paths';
	import OneLine from '$lib/components/OneLine.svelte';
	import Icon, { ICONS } from '$lib/components/Icon.svelte';
	import Written from '$lib/components/Written.svelte';
	import { linkTo } from '$lib/object-links';
	import Swatch from '$lib/components/Swatch.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import TodoCard from '$lib/components/TodoCard.svelte';
	import RatingBadges from '$lib/components/RatingBadges.svelte';
	import { armed } from '$lib/actions/armed';
	import { enhance } from '$lib/enhance';
	import { deserialize } from '$app/forms';
	import Modal from '$lib/components/Modal.svelte';
	import { isPhone } from '$lib/breakpoints';
	import Field from '$lib/components/Field.svelte';
	import MarkdownBox from '$lib/components/MarkdownBox.svelte';
	import PictureAttach from '$lib/components/PictureAttach.svelte';
	import RecordingAttach from '$lib/components/RecordingAttach.svelte';
	import FormGrid from '$lib/components/FormGrid.svelte';
	import { preloadData, goto, invalidateAll } from '$app/navigation';
	import { SECTION_COLORS } from '$lib/colors';
	import { navigating, page } from '$app/state';
	import { browser } from '$app/environment';
	import { tick, untrack } from 'svelte';
	import type { PageServerData, ActionData } from './$types.js';
	import AttributeFields from '$lib/components/AttributeFields.svelte';
	import NotebookField from '$lib/components/NotebookField.svelte';
	import MoreOptions from '$lib/components/MoreOptions.svelte';
	import RatingPicker from '$lib/components/RatingPicker.svelte';
	import { RATINGS } from '$lib/ratings.js';
	import {
		MAX_INTERVAL,
		occursOn,
		parseRecurrence,
		reanchor,
		serialiseRecurrence,
		WEEKLY,
		type Recurrence
	} from '$lib/recurrence.js';
	import {
		ATTRIBUTE_FORM,
		attributePairs,
		mergeSuggestions,
		parseStoredAttributes
	} from '$lib/attribute-keys.js';
	import { getAction } from '$lib/shortcuts';
	import { Calendar, DayGrid, TimeGrid, Interaction } from '@event-calendar/core';
	import '@event-calendar/core/index.css';
	import { useT } from '$lib/i18n';
	import { localDay, shiftDay } from '$lib/services/time';
	import { WEEKDAYS } from '$lib/bill-summary';
	import { say } from '$lib/said.svelte';
	import { notify } from '$lib/notify.svelte';
	import { swallowGhostClick } from '$lib/ghost-click';
	import { isTouch } from '$lib/breakpoints';
	import type { PlainKey } from '$lib/i18n/keys';

	const t = useT();

	/** Monday first, in the reader's language — the server's list is English. */
	const weekdayNames = $derived(WEEKDAYS.map((day) => t(day.label)));
	const now = useWhen();

	/** Whether a block repeats, as the two words the form offers. */
	const RECURRENCE_CHOICES: { value: string; label: PlainKey }[] = [
		{ value: 'weekly', label: 'app.comesBack' },
		{ value: 'once', label: 'app.onceOnly' }
	];
	import {
		baseGridOptions,
		floatingEvents,
		gridTimeZone,
		buildSlotEventsForDates,
		MAX_BLOCK_NOTES,
		occurrenceKey,
		parseLocalDate,
		buildExceptionalEvents,
		buildSubscribedEvents,
		buildBillEvents,
		buildTaskDayEvents,
		buildReminderEvents,
		placementFromDates,
		decodeEventId,
		weekdayToDate,
		fallsOn,
		describeGridEvent,
		eventFitsText,
		eventFitsSmallText,
		GRID_ZOOM_LEVELS,
		GRID_DEFAULT_ZOOM_INDEX,
		GRID_DAYS_DESKTOP,
		GRID_DAYS_MOBILE,
		hourToTime,
		windowForEvents,
		GRID_SNAP_DURATION,
		GRID_TAP_DURATION,
		tapStart,
		LIST_PARAM,
		LIST_VALUE,
		timeToMinutes,
		minutesToTime,
		type GridEventDetail,
		type GridEventKind
	} from '$lib/planner-grid.js';
	import { SPLIT_MEDIA } from '$lib/breakpoints';

	let { data, form }: { data: PageServerData; form: ActionData } = $props();

	type PlanView = 'day' | 'week' | 'month';

	let viewMode: PlanView = $state(data.view);

	/**
	 * A 7x24 grid needs roughly 90px per day column to stay readable, so below
	 * about 700px a week stops being a week and becomes seven strips of truncated
	 * text. Narrow screens fall back to the day, unless the URL asked for
	 * something else — an explicit `?view=week` is the user saying they want it.
	 */
	const NARROW_BREAKPOINT = 700;

	/**
	 * Whether the width question has been answered yet.
	 *
	 * The calendar must not be mounted before it has: mounting and then tearing
	 * it down in the same frame makes the library set scrollTop on an element it
	 * no longer has, which throws.
	 */
	let widthChecked = $state(false);
	/*
	 * Read synchronously where there is a window to read it from, so the first
	 * client render already agrees with the screen. The effect below still runs
	 * — it is what notices a resize — but by then there is nothing to correct.
	 */
	let narrowScreen = $state(
		browser
			? window.matchMedia(`(max-width: ${NARROW_BREAKPOINT - 1}px)`).matches
			: // The server's guess, from the cookie the effect below writes.
				untrack(() => data.narrow)
	);

	// One effect owns `viewMode`, because two of them assigning it is what makes
	// the calendar mount and unmount in the same frame.
	$effect(() => {
		if (typeof window === 'undefined') return;

		const query = window.matchMedia(`(max-width: ${NARROW_BREAKPOINT - 1}px)`);
		const apply = () => {
			narrowScreen = query.matches;
			widthChecked = true;
			/*
			 * Tell the server, for the next request.
			 *
			 * It cannot measure a screen, and without this a phone was served the
			 * week view, painted it, and switched to the day view as soon as the
			 * script ran — the Week button lighting up and going out on every
			 * visit. A year, `Lax`, and no personal information in it: which of
			 * two layouts to draw first.
			 */
			document.cookie = `onto_narrow=${query.matches ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
		};
		apply();
		query.addEventListener('change', apply);
		return () => query.removeEventListener('change', apply);
	});

	/**
	 * What the buttons show while the new view is still loading.
	 *
	 * Separate from `viewMode`, and that separation is the fix: setting the view
	 * optimistically redrew the grid in the new shape against the OLD data — a
	 * day grid holding a week's blocks, or a month holding one day's — for as
	 * long as the navigation took. On a phone that is a visible second of wrong
	 * information every time you change view.
	 *
	 * So the grid changes only when its data does, and the only thing that moves
	 * immediately is the pressed button, which is what makes a tap feel answered.
	 */
	let pendingView: PlanView | null = $state(null);

	$effect(() => {
		viewMode = data.view;
		pendingView = null;
	});

	/** What the screen shows: the view asked for, whatever the width. */
	const effectiveView = $derived<PlanView>(viewMode);

	/**
	 * Any view read as a list of its days rather than as the calendar.
	 *
	 * The calendar is the default everywhere; the list is asked for with the
	 * button beside the views, and kept in the address so it survives the
	 * arrows and a reload. Each day reads as a heading and its blocks in time
	 * order; the time grid is one press away on the day.
	 */
	const agenda = $derived(data.asList);

	/** The address's own part for the list, when it is on. */
	const listPart = $derived(data.asList ? [`${LIST_PARAM}=${LIST_VALUE}`] : []);

	/** Between the list and the calendar, keeping the view and the range. */
	function toggleList() {
		const parts: string[] = [`view=${viewMode}`];
		if (!data.range.isCurrent)
			parts.push(`from=${viewMode === 'month' ? data.range.month : data.range.from}`);
		if (!data.asList) parts.push(`${LIST_PARAM}=${LIST_VALUE}`);
		goto(resolve(`/calendar/calendar?${parts.join('&')}`), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	const gridDays = $derived(effectiveView === 'day' ? GRID_DAYS_MOBILE : GRID_DAYS_DESKTOP);

	/**
	 * Which day the single-day grid is showing.
	 *
	 * Tracks the day tabs, so moving between days and moving the grid are the
	 * same act rather than two independent cursors.
	 */
	const gridFrom = $derived(effectiveView === 'day' ? selectedDateStr() : data.range.from);
	/**
	 * The todo strip starts folded: it is a staging area, not the plan, and open
	 * by default it pushed the grid down the page on every load.
	 */
	let todosOpen = $state(false);

	let prefillTime = $state('09:00');
	const NEW_BLOCK_DURATION_MINUTES = 60;
	let createFormEl: HTMLElement | undefined = $state();
	/**
	 * The calendar itself, for the one thing done imperatively.
	 *
	 * Its published types describe the component as exporting nothing, though
	 * the component does export the calendar's own API — so the handle is held
	 * as `unknown` and narrowed once, here, rather than cast at each call.
	 */
	let ec: unknown = $state();
	const calendar = $derived(
		ec as { addEvent: (e: unknown) => unknown; unselect?: () => unknown } | undefined
	);

	const ZOOM_STORAGE_KEY = 'ontoplano:planner-grid-zoom';

	function storedZoomIndex(): number {
		if (!browser) return GRID_DEFAULT_ZOOM_INDEX;
		const stored = localStorage.getItem(ZOOM_STORAGE_KEY);
		if (stored === null) return GRID_DEFAULT_ZOOM_INDEX;
		const raw = Number(stored);
		if (!Number.isInteger(raw) || raw < 0 || raw >= GRID_ZOOM_LEVELS.length) {
			return GRID_DEFAULT_ZOOM_INDEX;
		}
		return raw;
	}

	let zoomIndex = $state(storedZoomIndex());
	let hovered: (GridEventDetail & { top: number; left: number; flip: boolean }) | null =
		$state(null);

	const slotHeight = $derived(GRID_ZOOM_LEVELS[zoomIndex]);
	/** A zoom as the stepper says it: against the default, in whole percent. */
	const zoomPercent = (height: number) =>
		Math.round((height / GRID_ZOOM_LEVELS[GRID_DEFAULT_ZOOM_INDEX]) * 100);
	/** The level whose percentage is widest written down — the most digits. */
	const widestZoom = Math.max(...GRID_ZOOM_LEVELS);

	function setZoom(index: number) {
		const next = Math.min(Math.max(index, 0), GRID_ZOOM_LEVELS.length - 1);
		if (next === zoomIndex) return;

		/*
		 * Zooming keeps the hour you were looking at, not the pixel.
		 *
		 * Every hour gets taller or shorter under the viewport, and left alone the
		 * scroller kept its pixel offset — which after a zoom is a different time,
		 * so examining a busy evening and pressing + threw the view back towards
		 * the morning. What is remembered is therefore a fraction of the day, not
		 * a number of pixels, and the anchor is the middle of the viewport rather
		 * than its top, because that is where somebody is looking.
		 *
		 * Put back by the effect below rather than here: the grid has not been
		 * laid out at the new height yet, and a scrollTop written now is
		 * overwritten by the calendar's own render.
		 */
		const el = scroller();
		zoomAnchor =
			el && el.scrollHeight > 0 ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : null;

		zoomIndex = next;
		hovered = null;
		if (browser) localStorage.setItem(ZOOM_STORAGE_KEY, String(next));
	}

	/** Where in the day we were, kept across a zoom. Null when nothing is owed. */
	let zoomAnchor: number | null = null;

	/*
	 * Put the day back where it was, once the grid is the new height.
	 *
	 * Re-applied over a handful of frames on purpose. The calendar re-renders in
	 * stages after a slot height changes and resets its scroller as it goes, so
	 * a single write — even one deferred by a frame — is landed on and lost. Six
	 * frames is a tenth of a second, invisible, and the only version of this that
	 * actually holds.
	 */
	$effect(() => {
		// The dependency: read into a variable, since a bare expression is a value
		// thrown away and the dependency goes with it.
		const height = slotHeight;
		if (zoomAnchor === null || height <= 0) return;

		const wanted = zoomAnchor;
		zoomAnchor = null;
		let frames = 0;
		let frame = requestAnimationFrame(function settle() {
			const el = scroller();
			if (el && el.scrollHeight > 0) {
				const top = wanted * el.scrollHeight - el.clientHeight / 2;
				el.scrollTop = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
				keptScroll = el.scrollTop;
			}
			if (frames++ < 6) frame = requestAnimationFrame(settle);
		});

		return () => cancelAnimationFrame(frame);
	});

	// Ctrl/Cmd+wheel over the grid zooms the grid instead of the whole page. The listener
	// must be non-passive for preventDefault() to take effect, hence the manual binding.
	function gridZoomWheel(node: HTMLElement) {
		const onWheel = (e: WheelEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			setZoom(zoomIndex + (e.deltaY < 0 ? 1 : -1));
		};
		node.addEventListener('wheel', onWheel, { passive: false });
		return {
			destroy() {
				node.removeEventListener('wheel', onWheel);
			}
		};
	}

	function showHover(info: { el: HTMLElement; event: Parameters<typeof describeGridEvent>[0] }) {
		/*
		 * Never on a touch screen.
		 *
		 * A tap synthesises `mouseenter`, and no `mouseleave` ever follows it —
		 * so the card appeared on the first tap and then sat over the grid for
		 * the rest of the session, including after the editor it opened was
		 * cancelled. It is a hover affordance and a phone does not hover; tapping
		 * a block opens the editor, which says everything this does and more.
		 */
		if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) return;

		const rect = info.el.getBoundingClientRect();
		const flip = rect.right + 260 > window.innerWidth;
		hovered = {
			...describeGridEvent(info.event, t),
			top: rect.top,
			left: flip ? rect.left : rect.right,
			flip
		};
	}

	// Sentinel value for the "+ New activity" option in the activity selects; the
	// server creates the activity as part of the same submission.
	const NEW_ACTIVITY = '__new__';

	/**
	 * The workout this block is, when it is one, and what was typed against it.
	 *
	 * Kept beside the tick rather than inside the form's own state: it is
	 * answered once, as the block is marked done, and thrown away with the
	 * dialog. A workout with nothing declared asks nothing.
	 */
	let measureAmounts = $state<string[]>([]);

	// One form creates and edits both kinds of block. A recurring slot and a
	// one-off differ only in "which day" — weekday versus date — so splitting
	// them into two forms only ever made the user pick the storage table.
	type BlockKind = 'slot' | 'exceptional';

	let showForm = $state(false);
	let repeat: 'weekly' | 'once' = $state('weekly');
	let editingKind: BlockKind | null = $state(null);
	let editingBlockId: number | null = $state(null);
	let confirmingFormDelete = $state(false);
	/** The plan's surface, for the browser's full screen. */
	let planSurface = $state<HTMLDivElement>();
	let fullscreen = $state(false);
	const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;

	$effect(() => {
		const follow = () => (fullscreen = document.fullscreenElement === planSurface);
		document.addEventListener('fullscreenchange', follow);
		return () => document.removeEventListener('fullscreenchange', follow);
	});

	function toggleFullscreen() {
		if (document.fullscreenElement) void document.exitFullscreen();
		else void planSurface?.requestFullscreen();
	}

	/** A repeating block being sent back to the to-do list, which ends its repeat. */
	let confirmingBackToTodo = $state(false);
	let formDate = $state('');
	let formWeekday = $state(0);
	// The Repeats control extends the weekly/one-off toggle rather than replacing
	// it: "every week" is still one click, the rest unfold from it.
	let recurrenceKind: 'weekly' | 'weekdays' | 'weeks' | 'days' | 'monthly' = $state('weekly');
	/*
	 * The days a `weekdays` block lands on, Monday-indexed.
	 *
	 * A thing that happens on Monday, Tuesday and Wednesday was three blocks —
	 * three to edit, three to move, three to delete, and nothing saying they
	 * were the same thing. The block's own `weekday` stays the first of these,
	 * so everything that reads a block's day still has an answer.
	 */
	let recurrenceDays = $state<number[]>([]);
	let recurrenceInterval = $state(2);
	let recurrenceMonthDay = $state(1);
	/**
	 * What an every-N rhythm counts from — a field, not a fact.
	 *
	 * It used to be hidden, posting the day the form was opened on, so opening
	 * an every-other-day block on a Wednesday to fix a typo moved its phase by
	 * a day. The form said "set above" about a date nothing above it could set.
	 * It is a date input now, filled with the day the block was made from: the
	 * square that was clicked on the grid, today for the New button, and the
	 * block's own anchor when one is being edited.
	 */
	let recurrenceAnchor = $state('');
	/** Arrived here from first run; dismissed with a click and never stored. */
	let showWelcome = $state(page.url.searchParams.get('welcome') === '1');

	let formRatings: Record<string, number | null> = $state({
		urgency: null,
		interest: null,
		ease: null
	});

	/** How many of the folded-away ratings currently carry a value. */
	const ratingsSet = $derived(Object.values(formRatings).filter((v) => v !== null).length);
	/*
	 * `task` is not a kind of block: it is an existing todo given this time,
	 * the way the tray's tap-then-tap does it, and it only exists while creating.
	 */
	let slotMode: 'category' | 'activity' | 'workout' | 'task' = $state('activity');
	let formTodoId = $state<number | null>(null);
	/*
	 * The activity is one field: what is typed. A name an activity already has
	 * (any case) is that activity; anything else is a new one, made on save,
	 * and the field says so with a pill. It was a list with "+ New activity…"
	 * at the bottom that opened a second field to type the name into.
	 */
	let activityText = $state('');
	const matchedActivity = $derived(
		data.activities.find(
			(a: { name: string }) => a.name.toLowerCase() === activityText.trim().toLowerCase()
		)
	);
	const activityChoice = $derived(matchedActivity ? String(matchedActivity.id) : NEW_ACTIVITY);
	const newActivityName = $derived(activityText.trim());
	let newActivityCategoryId = $state<number | null>(null);
	/*
	 * The rest of the form, held rather than read off the inputs.
	 *
	 * These were uncontrolled — `value=`, not `bind:value=` — which was fine
	 * while the form was the only thing that read them. The grid draws what the
	 * form is describing now, and it can only do that from state.
	 */
	let formStartTime = $state('09:00');
	let formDuration = $state(60);
	let formLabel = $state('');
	let labelBox = $state<HTMLTextAreaElement>();
	let formCategoryId = $state<number | null>(null);
	let formWorkoutId = $state<number | null>(null);
	let formNotebookId = $state<number | null>(null);
	let formAttributes = $state<[string, string][]>([]);
	/** Counts openings, so the attributes fold is drawn afresh for each block. */
	let formOpenings = $state(0);

	/*
	 * What the block form's header says about the block being edited.
	 *
	 * Three modes choose the thing three different ways, and the header says the
	 * same two facts however it was chosen: the thing's own name, and the
	 * category it belongs to, in that category's colour. A category block has no
	 * name of its own — the category *is* what it is — so that line is hidden.
	 */
	const tickedWorkout = $derived.by(() => {
		// Through a widened local, because reading `slotMode` narrows it for
		// everything below in this file — see `blockHeading`.
		const mode: string = slotMode;
		if (mode !== 'workout') return undefined;
		return data.workouts.find((w) => w.id === formWorkoutId);
	});

	const blockHeading = $derived.by(() => {
		const mode: string = slotMode;
		const category = (id: number | null | undefined) =>
			id === null || id === undefined ? undefined : data.categories.find((c) => c.id === id);
		/*
		 * The pill's two colours, which the category already carries.
		 *
		 * `colorLight` is the tint the app derives from every category colour —
		 * see `lightVariant` — so the pair is a readable one by construction
		 * rather than by picking white or black off a luminance number, which is
		 * the thing `blockHue` retired. Both are checked as plain hex before
		 * going anywhere near an inline style: they come out of a row somebody
		 * can type into.
		 */
		const hex = (value: string | undefined) =>
			value && /^#[0-9a-f]{3,8}$/i.test(value.trim()) ? value.trim() : '';
		const pill = (chosen: { name: string; color: string; colorLight: string } | undefined) => ({
			categoryName: chosen?.name ?? '',
			ink: hex(chosen?.color),
			face: hex(chosen?.colorLight)
		});

		if (mode === 'workout') {
			const workout = data.workouts.find((w) => w.id === formWorkoutId);
			return {
				name: workout?.title ?? '',
				...pill(undefined),
				categoryName: workout?.categoryName ?? ''
			};
		}
		if (mode === 'category') return { name: '', ...pill(category(formCategoryId)) };
		if (mode === 'task') {
			const todo = data.todos.find((one) => one.id === formTodoId);
			return { name: todo?.title ?? '', ...pill(category(todo?.categoryId)) };
		}

		const activity =
			activityChoice === NEW_ACTIVITY
				? undefined
				: data.activities.find((a) => String(a.id) === activityChoice);
		return {
			name: activityChoice === NEW_ACTIVITY ? newActivityName : (activity?.name ?? ''),
			...pill(
				category(activityChoice === NEW_ACTIVITY ? newActivityCategoryId : activity?.categoryId)
			)
		};
	});
	// Offset into the visible window (0 = the day it starts on, i.e. today by
	// default), not a Monday-indexed weekday. The weekday is derived from it.
	let selectedOffset: number = $state(0);
	let selectedIndex: number = $state(0);

	const selectedDayInfo = $derived(data.range.days[selectedOffset] ?? data.range.days[0]);
	const selectedWeekday = $derived(selectedDayInfo.weekday);

	let selectedIds: Set<number> = $state(new Set());
	let multiselect = $state(false);
	let showCopyPanel = $state(false);
	let copyTargetDays: Set<number> = $state(new Set());
	let confirmingDelete: string | null = $state(null);
	let confirmingBulkDelete = $state(false);
	let schemesExpanded = $state(false);
	/** The phone opens with the calendar in view; secondary plan controls unfold on demand. */
	let mobileControlsOpen = $state(false);
	let newSchemeName = $state('');
	let confirmingLoadSchemeId: number | null = $state(null);
	let confirmingDeleteSchemeId: number | null = $state(null);
	let confirmingTemplate: string | null = $state(null);
	/*
	 * The subscribed-calendars panel, folded to begin with. It is set up once
	 * and then read never, and the drawer it lives in is opened for the schemes
	 * above it.
	 */
	let calendarsOpen = $state(false);
	let showCsvImport = $state(false);

	let timeInput: HTMLInputElement | undefined = $state(undefined);

	type Slot = (typeof data.slots)[number];
	type Exceptional = (typeof data.exceptionals)[number];

	function findSlot(id: number): Slot | null {
		return data.slots.find((s: Slot) => s.id === id) ?? null;
	}

	function findExceptional(id: number): Exceptional | null {
		return data.exceptionals.find((e: Exceptional) => e.id === id) ?? null;
	}

	function selectedDateStr(): string {
		return selectedDayInfo.date;
	}

	function selectOffsetForDate(date: string) {
		const offset = data.range.days.findIndex((d: { date: string }) => d.date === date);
		if (offset >= 0) selectedOffset = offset;
	}

	function isSlotSuppressed(slotId: number): boolean {
		const date = selectedDateStr();
		return data.suppressions.some(
			(s: { slotId: number; date: string }) => s.slotId === slotId && s.date === date
		);
	}

	/**
	 * The blocks the selected day actually has, for keyboard navigation.
	 *
	 * Asked of each block's rule rather than its weekday: a fortnightly block
	 * is not on the day in its off week, and one that comes back every two days
	 * is on days its weekday never names.
	 */
	function slotsOnSelectedDay(): Slot[] {
		const date = parseLocalDate(selectedDateStr());
		return data.slots.filter((s: Slot) => occursOn(parseRecurrence(s.recurrence), date, s.weekday));
	}

	function formatWeekDate(dateStr: string): string {
		return dayOf(dateStr, now());
	}

	/** What the activity field opens on: the block's own, or the first there is. */
	function defaultActivityText(activityId: number | null | undefined): string {
		const own = data.activities.find((a: { id: number }) => a.id === activityId);
		return (own ?? data.activities[0])?.name ?? '';
	}

	function openForm() {
		formOpenings += 1;
		showForm = true;
		confirmingFormDelete = false;
		/*
		 * The hover card goes when the editor arrives.
		 *
		 * `eventMouseLeave` never fires once a dialog covers the grid, so the
		 * card outlived the block it was about: open one, delete it, and the
		 * card was still standing in the column at the hour the block used to
		 * be, with nothing underneath it. The editor says everything the card
		 * does and more, so there is nothing to keep either way.
		 */
		hovered = null;
		if (editingKind !== null) tick().then(() => timeInput?.focus());
	}

	/*
	 * A new block half written, kept across an accidental close.
	 *
	 * Escape, the backdrop or the back arrow used to throw it away, so the
	 * next press on the grid opened a blank form over the one that had been
	 * filled in. What was written comes back on the next new block; the day
	 * and the hour come from that press, which is the one thing it says.
	 * Cancel and a save are somebody finishing with it, and those let it go —
	 * the same bargain `$lib/kept-form` makes for the capture dialog, kept as
	 * state here because most of this form is pickers, not fields.
	 */
	type BlockDraft = {
		slotMode: 'category' | 'activity' | 'workout' | 'task';
		activityText: string;
		newActivityCategoryId: number | null;
		formLabel: string;
		formCategoryId: number | null;
		formWorkoutId: number | null;
		formNotebookId: number | null;
		formAttributes: [string, string][];
		formRatings: Record<string, number | null>;
		remindLead: number | string;
		moreLeads: number[];
		formDuration: number;
	};
	let blockDraft: BlockDraft | null = null;
	/** A save in flight: the dialog steps away for it, and that is not an accident. */
	let savingBlock = false;
	/**
	 * Whether the open form is a new block that has not been finished with.
	 * Set when it opens, because by the time the dialog says it closed,
	 * `closeForm` has already cleared what would otherwise say so.
	 */
	let draftable = false;

	function keepBlockDraft() {
		if (savingBlock || !draftable || slotMode === 'task') return;
		draftable = false;
		if (!formLabel.trim() && !activityText.trim()) return;
		blockDraft = {
			slotMode,
			activityText,
			newActivityCategoryId,
			formLabel,
			formCategoryId,
			formWorkoutId,
			formNotebookId,
			formAttributes: formAttributes.map(([k, v]) => [k, v]),
			formRatings: { ...formRatings },
			remindLead,
			moreLeads: [...moreLeads],
			formDuration
		};
		say(t('captureDialog.savedAsDraft'));
	}

	function restoreBlockDraft() {
		if (!blockDraft) return;
		({
			slotMode,
			activityText,
			newActivityCategoryId,
			formLabel,
			formCategoryId,
			formWorkoutId,
			formNotebookId,
			formAttributes,
			formRatings,
			remindLead,
			moreLeads,
			formDuration
		} = blockDraft);
		blockDraft = null;
	}

	function closeForm() {
		showForm = false;
		editingKind = null;
		editingBlockId = null;
		confirmingFormDelete = false;
		// And again on the way out, for a card raised while the dialog was open
		// — a pointer crossing the grid behind it still reaches the calendar.
		hovered = null;
		/*
		 * The ghost the drag left behind.
		 *
		 * Dragging out a square on the grid leaves the calendar holding a
		 * selection it draws as `ec-event ec-preview` — a box with the time
		 * range on it and no title. It is a real event as far as the layout is
		 * concerned, so while it is there the block just created has to share
		 * the column with it and comes out as a sliver down the left edge: the
		 * time shows, the rectangle does not. The calendar drops it by itself
		 * on a click outside, which is why it only sometimes went wrong —
		 * submitting from the keyboard never clicked anywhere.
		 */
		calendar?.unselect?.();
	}

	function startEdit(slot: Slot) {
		const rec = parseRecurrence(slot.recurrence);
		recurrenceKind = rec.kind;
		recurrenceDays = rec.kind === 'weekdays' ? rec.days : [slot.weekday];
		// A rule written before rhythms had a start date carries none, and editing
		// one must not quietly give it today's — that would cut off a routine that
		// has been running for a year.
		recurrenceAnchor = rec.anchor ?? '';
		if (rec.kind === 'weeks' || rec.kind === 'days') recurrenceInterval = rec.interval;
		if (rec.kind === 'monthly') recurrenceMonthDay = rec.day;
		formRatings = {
			urgency: slot.urgency ?? null,
			interest: slot.interest ?? null,
			ease: slot.ease ?? null
		};
		editingKind = 'slot';
		editingBlockId = slot.id;
		measureAmounts = [];
		repeat = 'weekly';
		formWeekday = slot.weekday;
		slotMode = slot.mode as 'category' | 'activity' | 'workout';
		activityText = defaultActivityText(slot.activityId);
		remindLead = slot.remindLeadMinutes ?? 0;
		moreLeads = leadsOfBlock('slot', slot.id);
		draftable = false;
		formStartTime = slot.startTime;
		formDuration = slot.durationMinutes;
		formLabel = slot.label ?? '';
		formCategoryId = slot.categoryId ?? data.categories[0]?.id ?? null;
		formWorkoutId = slot.workoutId ?? data.workouts[0]?.id ?? null;
		formNotebookId = slot.notebookId ?? null;
		formAttributes = attributePairs(parseStoredAttributes(slot.attributes));
		openForm();
	}

	function startEditExceptional(exc: Exceptional) {
		formRatings = {
			urgency: exc.urgency ?? null,
			interest: exc.interest ?? null,
			ease: exc.ease ?? null
		};
		editingKind = 'exceptional';
		editingBlockId = exc.id;
		measureAmounts = [];
		repeat = 'once';
		formDate = exc.date;
		slotMode = exc.mode as 'category' | 'activity' | 'workout';
		activityText = defaultActivityText(exc.activityId);
		remindLead = exc.remindLeadMinutes ?? 0;
		moreLeads = leadsOfBlock('oneoff', exc.id);
		draftable = false;
		formStartTime = exc.startTime;
		formDuration = exc.durationMinutes;
		formLabel = exc.label ?? '';
		formCategoryId = exc.categoryId ?? data.categories[0]?.id ?? null;
		formWorkoutId = exc.workoutId ?? data.workouts[0]?.id ?? null;
		formNotebookId = exc.notebookId ?? null;
		formAttributes = attributePairs(parseStoredAttributes(exc.attributes));
		openForm();
	}

	/**
	 * `anchor` is the day the rhythm starts, and it defaults to the day being
	 * looked at rather than to today: somebody planning next week means the
	 * block to start next week, and a block that starts after the day it is
	 * drawn on is a block that does not appear where it was just drawn.
	 */
	function startNew(
		mode: 'weekly' | 'once' = 'weekly',
		anchor: string = selectedDateStr(),
		durationMinutes = NEW_BLOCK_DURATION_MINUTES
	) {
		measureAmounts = [];
		recurrenceKind = 'weekly';
		recurrenceDays = [selectedWeekday];
		recurrenceAnchor = anchor;
		recurrenceInterval = 2;
		recurrenceMonthDay = 1;
		formRatings = { urgency: null, interest: null, ease: null };
		editingKind = null;
		editingBlockId = null;
		repeat = mode;
		formWeekday = selectedWeekday;
		formDate = selectedDateStr();
		slotMode = 'activity';
		formTodoId = null;
		activityText = '';
		newActivityCategoryId = data.categories[0]?.id ?? null;
		remindLead = 0;
		moreLeads = [];
		formStartTime = prefillTime;
		formDuration = durationMinutes;
		formLabel = '';
		formCategoryId = data.categories[0]?.id ?? null;
		formWorkoutId = data.workouts[0]?.id ?? null;
		formNotebookId = null;
		formAttributes = [];
		restoreBlockDraft();
		openForm();
		draftable = true;
	}

	/** Swap a block between repeating and one-off, keeping everything else. */
	async function convertRepeat() {
		if (editingBlockId === null || editingKind === null) return;

		const body = new FormData();
		body.set('id', String(editingBlockId));
		body.set('to', editingKind === 'slot' ? 'once' : 'weekly');
		// Which day a converted weekly block lands on: the one being looked at.
		body.set('date', editingKind === 'slot' ? selectedDateStr() : formDate || selectedDateStr());

		const result = await postGridAction(
			'convertRepeat',
			body,
			'Could not change how this repeats.'
		);
		if (!result) return;

		// The form stays open. Changing how something repeats is rarely the only
		// thing being changed, and closing on the way past means reopening it to
		// carry on — which is also how somebody loses what they had typed.
		await invalidateAll();
		const nowOneOff = editingKind === 'slot';
		editingKind = nowOneOff ? 'exceptional' : 'slot';
		/*
		 * The block is a new row in the other table, with a new id.
		 *
		 * Keeping the old one is what made the second switch answer "Not
		 * found" — and Save post to a row that no longer exists, or to an
		 * unrelated one that happened to carry the same number over there.
		 */
		editingBlockId = Number(result.id);

		/*
		 * And the form follows it.
		 *
		 * `editingKind` is what the server was told; `repeat` is what the form
		 * draws. Only the first was moved, so a block made once-only kept the
		 * rhythm panel and the weekday picker it no longer has, and one made
		 * recurrent was asked for a date and never for a rhythm. Both of those
		 * are fields that do not exist on the thing being edited.
		 *
		 * The day travels with it, in whichever direction: a one-off is on the
		 * date it was converted on, and a weekly block repeats on that date's
		 * weekday.
		 */
		repeat = nowOneOff ? 'once' : 'weekly';
		if (nowOneOff) formDate = selectedDateStr();
		else {
			const from = formDate || selectedDateStr();
			// Monday-indexed, which is what `weekday` means everywhere here.
			formWeekday = (new Date(`${from}T00:00:00`).getDay() + 6) % 7;
			recurrenceAnchor = from;
		}
	}

	/**
	 * Where a drop or a tap landed on the grid, in calendar terms.
	 *
	 * The calendar has no external-drop support, so this reads the geometry
	 * back: which day column the pointer is over, and how far down the body it
	 * fell. Returns null when the pointer is outside the grid, which is how a
	 * drop onto the toolbar or the page margin gets ignored rather than
	 * scheduling something at a guessed time.
	 *
	 * The column is found by horizontal position rather than by what was under
	 * the pointer, because the events are drawn in a layer of their own beside
	 * the day columns rather than inside them — landing on an existing block
	 * used to find no day at all and silently do nothing.
	 */
	function dropTarget(e: {
		target: EventTarget | null;
		clientX: number;
		clientY: number;
	}): DropSpot | null {
		const root = (e.target as HTMLElement | null)?.closest('.ec');
		const bodyEl = root?.querySelector('.ec-body');
		if (!bodyEl) return null;

		const bodyRect = bodyEl.getBoundingClientRect();
		if (bodyRect.height === 0) return null;

		// The day columns in the body, in order, matched against the dates the
		// grid is currently showing.
		const columns = [...bodyEl.querySelectorAll('.ec-day:not(.ec-sidebar)')];
		const index = columns.findIndex((c) => {
			const r = c.getBoundingClientRect();
			return e.clientX >= r.left && e.clientX <= r.right;
		});
		if (index === -1) return null;

		const days =
			gridDays === 1 ? [selectedDateStr()] : data.range.days.map((d: { date: string }) => d.date);
		const date = days[index];
		if (!date) return null;

		const minMinutes = timeToMinutes(gridMinTime);
		const span = timeToMinutes(gridMaxTime) - minMinutes;
		const fraction = Math.min(Math.max((e.clientY - bodyRect.top) / bodyRect.height, 0), 1);

		// Snapped to the same step a drag uses, so a dropped todo lands on the
		// same gridlines as everything else.
		const snap = timeToMinutes(GRID_SNAP_DURATION);
		const minutes = Math.floor((minMinutes + fraction * span) / snap) * snap;

		/*
		 * And where that lands on screen, so the drop can be drawn rather than
		 * described.
		 *
		 * A chip in the corner reading "2026-09-02 · 09:30" is a sentence to read
		 * while your hand is holding a drag. The block itself, drawn where it
		 * would go, is the answer to the same question with nothing to read.
		 * Measured against the grid wrapper because that is what the ghost is
		 * positioned inside.
		 */
		let box: DropSpot['box'];
		const wrap = gridWrap?.getBoundingClientRect();
		if (wrap) {
			const column = columns[index].getBoundingClientRect();
			const top = bodyRect.top + ((minutes - minMinutes) / span) * bodyRect.height;
			box = {
				left: column.left - wrap.left,
				width: column.width,
				top: top - wrap.top,
				height: Math.max((NEW_TODO_MINUTES / span) * bodyRect.height, 12)
			};
		}

		return { date, startTime: minutesToTime(minutes), box };
	}

	/** Where a drop would land, and the rectangle it would occupy there. */
	type DropSpot = {
		date: string;
		startTime: string;
		box?: { left: number; top: number; width: number; height: number };
	};

	/** What a todo dropped on the grid is given, in minutes. */
	const NEW_TODO_MINUTES = 30;

	let gridWrap: HTMLElement | undefined = $state();

	/*
	 * The week and the day end where the window does, on a desktop.
	 *
	 * They were 70vh (62 for a day) whatever stood above and below them, so
	 * the page came out a little taller than the window: the grid scrolled
	 * inside itself and the page scrolled as well, the last few lines of it
	 * reachable only by wheeling somewhere that was not the grid. Now the grid
	 * takes what is left — measured as how far the page overshoots the window,
	 * taken off the grid — and the page ends with it. Not the month, which is
	 * taller than the window on purpose, and not a phone, where the page is
	 * the scroller and the grid is drawn whole.
	 */
	const FILL_MIN_PX = 384;
	let fillPx = $state<number | null>(null);
	$effect(() => {
		const wrap = gridWrap;
		if (!wrap || effectiveView === 'month') {
			fillPx = null;
			return;
		}
		const desktop = window.matchMedia(SPLIT_MEDIA);
		const fit = () => {
			if (!desktop.matches) return void (fillPx = null);
			const page = document.scrollingElement ?? document.documentElement;
			const over = page.scrollHeight - page.clientHeight;
			const next = Math.max(FILL_MIN_PX, Math.round(wrap.offsetHeight - over));
			if (Math.abs(next - (fillPx ?? 0)) > 1) fillPx = next;
		};
		const watching = new ResizeObserver(() => requestAnimationFrame(fit));
		watching.observe(document.body);
		desktop.addEventListener('change', fit);
		fit();
		return () => {
			watching.disconnect();
			desktop.removeEventListener('change', fit);
		};
	});

	/**
	 * Where the week begins, as one choice rather than two nudges.
	 *
	 * The window slides to the nearest day that is that weekday — at most three
	 * days either way — so the week being looked at stays mostly on screen.
	 */
	const weekStartWeekday = $derived(data.range.days[0]?.weekday ?? 0);
	const weekStartOptions = $derived(
		weekdayNames.map((name, i) => ({
			value: String(i),
			label: name,
			// A phone's toolbar has no room for the word; the picker's label says it.
			face: narrowScreen ? name.slice(0, 3) : t('tasks.plan.startsOn', { day: name.slice(0, 3) })
		}))
	);

	function startWeekOn(weekday: number) {
		let shift = (weekday - weekStartWeekday + 7) % 7;
		if (shift > 3) shift -= 7;
		if (shift !== 0) goToRange(shiftDay(data.range.from, shift));
	}

	/*
	 * Narrowing the strip: the header a task list has, over pills rather than
	 * cards. Eighty tasks as one wrapped paragraph of chips was a wall to hunt
	 * through; this is the same search, notebook, labels and order the list
	 * uses, and only the first few of what is left, in a box that scrolls.
	 */
	/** How many cards the strip shows before "Show all": about three rows. */
	const TRAY_SHOWN = 12;
	let trayAll = $state(false);
	/*
	 * No tick on the strip. Finishing a task here took it off the strip and
	 * out of sight, to a page somebody had not opened — the strip is for
	 * putting tasks on the week; the list is where they are finished.
	 */
	const TRAY_ORDERS = ['due', 'priority', 'created'] as const;
	type TrayOrder = (typeof TRAY_ORDERS)[number];
	const TRAY_ORDER_LABELS: Record<TrayOrder, PlainKey> = {
		due: 'tasks.plan.due',
		priority: 'todoRows.priority',
		created: 'todoRows.added'
	};
	type TrayTodo = (typeof data.todos)[number];

	let trayLooking = $state('');
	let trayNotebook = $state('');
	let trayTags = $state<TagFilter>(NO_TAG_FILTER);
	let trayOrder = $state<TrayOrder>('due');
	let trayDirection = $state<'asc' | 'desc'>('desc');

	const trayNarrowed = $derived(trayNotebook !== '' || isTagFiltering(trayTags));
	const trayNotebooks = $derived([
		{ value: '', label: t('todoRows.everyNotebook') },
		{ value: 'none', label: t('todoRows.notInOne') },
		...[
			...new Map(
				data.todos
					.filter((one: TrayTodo) => one.notebookId !== null)
					.map((one: TrayTodo) => [String(one.notebookId), one.notebookTitle ?? ''])
			)
		].map(([value, label]) => ({ value, label }))
	]);
	const trayTagNames = $derived(
		[...new Set(data.todos.flatMap((one: TrayTodo) => one.tags.map((tag) => tag.name)))].sort()
	);

	const trayMatches = $derived.by(() => {
		const wanted = trayLooking.trim().toLowerCase();
		let rows: TrayTodo[] = [...data.todos];
		rows = rows.filter((one: TrayTodo) =>
			trayNotebook === ''
				? true
				: trayNotebook === 'none'
					? one.notebookId === null
					: String(one.notebookId) === trayNotebook
		);
		rows = rows.filter((one) =>
			passesTagFilter(
				one.tags.map((tag) => tag.name),
				trayTags
			)
		);
		if (wanted)
			rows = rows.filter(
				(one) =>
					one.title.toLowerCase().includes(wanted) ||
					(one.notes ?? '').toLowerCase().includes(wanted) ||
					one.tags.some((tag) => tag.name.includes(wanted))
			);
		// `desc` is each order's natural way: today first, the best first, the
		// newest first. The arrow turns it round.
		const sorted =
			trayOrder === 'priority'
				? [...rows].sort(compareByPriority)
				: trayOrder === 'created'
					? [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
					: rows;
		return trayDirection === 'desc' ? sorted : [...sorted].reverse();
	});

	function clearTray() {
		trayNotebook = '';
		trayTags = NO_TAG_FILTER;
	}

	/**
	 * The same thing as a drag, for a finger.
	 *
	 * HTML5 drag-and-drop does not exist on touch, so the rail's whole purpose —
	 * put this todo at that hour — was unreachable on a phone while the hint
	 * cheerfully said to drag one. Tapping a todo arms it and the next tap on
	 * the grid places it. It works with a mouse too, which is one behaviour
	 * fewer to explain.
	 */
	let placingTodoId: number | null = $state(null);
	const placingTodo = $derived(data.todos.find((t: { id: number }) => t.id === placingTodoId));

	async function scheduleTodoAt(todoId: number, target: { date: string; startTime: string }) {
		const body = new FormData();
		body.set('todoId', String(todoId));
		body.set('date', target.date);
		body.set('startTime', target.startTime);
		body.set('durationMinutes', String(NEW_TODO_MINUTES));

		const result = await postGridAction('scheduleTodo', body, 'Could not schedule that todo.');
		if (!result) return;
		await invalidateAll();
	}

	/**
	 * Placing beats every other reading of a tap on the grid.
	 *
	 * It has to be pointer events rather than `click`: an existing block is
	 * draggable, and the calendar swallows the pointer to start its own drag, so
	 * a tap that lands on one never becomes a click at all. Capture-phase, and
	 * propagation stopped, so the calendar does not also read the tap as "make a
	 * block here".
	 *
	 * The down/up pair with a movement threshold is what keeps a scroll from
	 * counting as a placement — a finger dragging the grid up is not choosing a
	 * time.
	 */
	let placeStart: { x: number; y: number } | null = null;
	const PLACE_SLOP = 10;

	/* ── Tap or hold, on a finger ────────────────────────────────────────────────
	 *
	 * The grid's way of making a block is to drag out a shape on empty space,
	 * and on a touch screen that gesture belongs to the page: a finger dragging
	 * the grid is scrolling, so there was no way at all to create a block by
	 * touching the calendar. The hint under it said "drag to create" to a phone
	 * that could not.
	 *
	 * A tap opens the form at that day and hour — on the hour, whichever
	 * quarter the finger landed in (`GRID_TAP_DURATION`), or where the block
	 * before it ends when that is later (`tapStart`). Holding still for `HOLD_MS`
	 * does the same before release; moving cancels both, leaving the gesture
	 * to scroll the page.
	 *
	 * Neither gesture arms on an existing block, which has its own gestures.
	 */
	const HOLD_MS = 450;
	const HOLD_SLOP = 12;
	let holdTimer: ReturnType<typeof setTimeout> | null = null;
	let holdFrom: { x: number; y: number } | null = null;
	/** Set when a hold created something, so the release is not read again. */
	let holdFired = false;

	/*
	 * Where a finger is pressing empty grid, drawn at once.
	 *
	 * The block's own preview comes with its form, after the release — and a
	 * tap that shows nothing until the finger lifts reads as a grid that did
	 * not notice. So the press itself draws the block it is about to make, at
	 * the start a tap there would give it; moving the finger, which is a
	 * scroll, takes it away, and the form's preview takes its place.
	 */
	let pressedAt: { date: string; startTime: string } | null = $state(null);

	function cancelHold(keepPress = false) {
		if (holdTimer !== null) clearTimeout(holdTimer);
		holdTimer = null;
		holdFrom = null;
		if (!keepPress) pressedAt = null;
	}

	function armHold(e: PointerEvent) {
		if (e.pointerType !== 'touch') return;
		// An existing block answers to its own press; only empty grid creates.
		if ((e.target as HTMLElement | null)?.closest('.ec-event')) return;

		const target = dropTarget(e);
		if (!target) return;

		holdFrom = { x: e.clientX, y: e.clientY };
		holdFired = false;
		pressedAt = {
			date: target.date,
			startTime: tapStart(target.startTime, GRID_TAP_DURATION, target.date, gridEvents)
		};
		holdTimer = setTimeout(() => {
			holdTimer = null;
			holdFrom = null;
			holdFired = true;
			selectOffsetForDate(target.date);
			prefillTime = tapStart(target.startTime, GRID_TAP_DURATION, target.date, gridEvents);
			startNew(repeat, target.date);
			tick().then(() => createFormEl?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
		}, HOLD_MS);
	}

	function onGridPointerMove(e: PointerEvent) {
		if (!holdFrom) return;
		if (
			Math.abs(e.clientX - holdFrom.x) > HOLD_SLOP ||
			Math.abs(e.clientY - holdFrom.y) > HOLD_SLOP
		)
			cancelHold();
	}

	function onGridPointerDown(e: PointerEvent) {
		if (placingTodoId === null) {
			armHold(e);
			return;
		}
		cancelHold();
		placeStart = { x: e.clientX, y: e.clientY };
		e.stopPropagation();
	}

	/**
	 * Ends the calendar library's own gesture after a release this page kept.
	 *
	 * The library starts a gesture on every press of the grid and ends it on the
	 * window's `pointerup` — the one `onGridPointerUp` stops when it answers a
	 * press itself. Left running, its long-press timer fires a moment later and
	 * it cancels every `touchmove` on the page from then on, wherever it lands:
	 * the sheet the tap opened could not be scrolled until something cancelled
	 * the gesture for it.
	 */
	function endCalendarGesture() {
		window.dispatchEvent(new PointerEvent('pointercancel', { isPrimary: true }));
	}

	async function onGridPointerUp(e: PointerEvent) {
		const tappedEmptyGrid = e.pointerType === 'touch' && holdFrom !== null;
		const tapMoved = holdFrom
			? Math.abs(e.clientX - holdFrom.x) > HOLD_SLOP || Math.abs(e.clientY - holdFrom.y) > HOLD_SLOP
			: true;
		// The press's preview stays until the form it opens draws its own.
		cancelHold(true);
		if (holdFired) {
			// The form is already open on this spot; the release must not also
			// reach the calendar as a tap.
			holdFired = false;
			e.preventDefault();
			e.stopPropagation();
			endCalendarGesture();
			swallowGhostClick();
			return;
		}
		if (placingTodoId === null && tappedEmptyGrid && !tapMoved) {
			const target = dropTarget(e);
			if (!target) return;
			e.preventDefault();
			e.stopPropagation();
			endCalendarGesture();
			selectOffsetForDate(target.date);
			prefillTime = tapStart(target.startTime, GRID_TAP_DURATION, target.date, gridEvents);
			// The tap's mouse events follow, and would land on the sheet this
			// opens and take focus out of its first field — see $lib/ghost-click.
			swallowGhostClick();
			startNew(repeat, target.date);
			return;
		}
		pressedAt = null;
		const start = placeStart;
		placeStart = null;
		if (placingTodoId === null || !start) return;
		if (Math.abs(e.clientX - start.x) > PLACE_SLOP || Math.abs(e.clientY - start.y) > PLACE_SLOP)
			return;

		const target = dropTarget(e);
		if (!target) return;

		e.preventDefault();
		e.stopPropagation();
		endCalendarGesture();

		const todoId = placingTodoId;
		placingTodoId = null;
		await scheduleTodoAt(todoId, target);
	}

	/* ── Multi-select ──────────────────────────────────────────────────────────
	 *
	 * Shift-drag draws a rectangle over the grid and selects every block it
	 * touches; dragging any one of them then moves the whole set by the same
	 * amount.
	 *
	 * The rectangle has to intercept the mousedown before event-calendar sees
	 * it, because the calendar reads a plain drag on empty space as "create a
	 * block here". Hence capture-phase listeners that stop propagation while
	 * Shift is held, and leave every other gesture untouched.
	 */
	type Marquee = { x1: number; y1: number; x2: number; y2: number };

	let selectedEventIds: Set<string> = $state(new Set<string>());

	/**
	 * True from the start of a shift-drag until just after it ends.
	 *
	 * event-calendar decides a drag was a "select" once the pointer is released,
	 * and by then the shift key may already be up — so the flag, not the
	 * modifier, is what tells the two gestures apart.
	 */
	let marqueeJustFinished = false;
	let marquee: Marquee | null = $state<Marquee | null>(null);
	let gridEl: HTMLElement | undefined = $state();

	/**
	 * Where the grid was scrolled to, kept across a change.
	 *
	 * Everything that edits a block reloads the page's data, the calendar
	 * re-renders, and event-calendar scrolls back to its `scrollTime` — the
	 * first hour of the day. So finishing a block at eight in the evening threw
	 * you back to six in the morning, and every edit cost a scroll.
	 *
	 * Kept, not fought: the position is recorded as it changes and put back
	 * after a re-render that did not mean to move it. A re-render that *did* —
	 * a different week, a different view — clears it, because landing where you
	 * were looking at the last week is not helpful.
	 */
	let keptScroll = 0;

	/** What a scroll position belongs to. Changing this is a deliberate jump. */
	const gridKey = $derived(`${effectiveView}:${data.range.from}`);

	function scroller(): HTMLElement | null {
		if (narrowScreen && !fullscreen) return gridEl?.closest('.page-gutter') ?? null;
		return gridEl?.querySelector('.ec-main') ?? null;
	}

	/*
	 * Recorded on the way past. `capture: true` because the scroller is inside
	 * the calendar's own tree and scroll does not bubble.
	 */
	$effect(() => {
		const root = scroller();
		if (!root) return;

		const onScroll = (event: Event) => {
			const target = event.target;
			if (target === root) {
				keptScroll = root.scrollTop;
			}
		};

		root.addEventListener('scroll', onScroll, true);
		return () => root.removeEventListener('scroll', onScroll, true);
	});

	// A deliberate jump: forget where we were.
	$effect(() => {
		// Read into something, not as a bare expression: an expression whose value
		// is thrown away is one a compiler is free to drop, and the dependency
		// would go with it.
		if (gridKey) keptScroll = 0;
	});

	/*
	 * Put it back after the data changed.
	 *
	 * `data` is the dependency, so this runs on the reload every edit causes.
	 * `requestAnimationFrame` because the calendar sets its own scrollTop while
	 * rendering, and setting ours first would be overwritten by it.
	 */
	$effect(() => {
		// `gridEvents`, not `data`: it is what the calendar is actually given, and
		// it is recomputed whenever anything on the day changes. Read into a
		// variable rather than named as a bare expression, which is a value
		// thrown away and a dependency with it.
		const onTheGrid = gridEvents.length;
		if (keptScroll <= 0 || onTheGrid < 0) return;

		const wanted = keptScroll;
		const frame = requestAnimationFrame(() => {
			const el = scroller();
			if (!el) return;
			// Never past the end: a day that lost its last block is shorter than
			// it was, and scrolling to where the bottom used to be is a blank.
			el.scrollTop = Math.min(wanted, el.scrollHeight - el.clientHeight);
		});

		return () => cancelAnimationFrame(frame);
	});

	const marqueeRect = $derived(
		marquee
			? {
					left: Math.min(marquee.x1, marquee.x2),
					top: Math.min(marquee.y1, marquee.y2),
					width: Math.abs(marquee.x2 - marquee.x1),
					height: Math.abs(marquee.y2 - marquee.y1)
				}
			: null
	);

	function selectionSurface(node: HTMLElement) {
		gridEl = node;

		/*
		 * The calendar's own drag-out box, alive only while a finger or a
		 * pointer is down.
		 *
		 * It draws a solid blue block with a time on it while you drag out an
		 * hour, which is a picture of a block that does not exist and looks
		 * exactly like one that does — and if anything went wrong before it was
		 * cleared, it stayed there. The stylesheet hides it outright; this
		 * class brings it back, dashed, for the one moment it is useful, and
		 * takes it away again on release whatever else happens. A shift-drag
		 * never gets it at all: that gesture is the selection rectangle, and
		 * two overlapping answers to "what am I dragging" is one too many.
		 */
		const DRAGGING = 'og-dragging-out';
		const down = (e: PointerEvent) => {
			if (e.button !== 0 && e.pointerType === 'mouse') return;
			node.classList.toggle(DRAGGING, !e.shiftKey);
		};
		const up = () => node.classList.remove(DRAGGING);

		node.addEventListener('pointerdown', down);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);

		const onMouseDown = (e: MouseEvent) => {
			if (!e.shiftKey || e.button !== 0) return;
			// Keep the calendar from starting its own drag-to-create.
			e.preventDefault();
			e.stopPropagation();

			marqueeJustFinished = true;
			const rect = node.getBoundingClientRect();
			marquee = {
				x1: e.clientX - rect.left,
				y1: e.clientY - rect.top,
				x2: e.clientX - rect.left,
				y2: e.clientY - rect.top
			};

			const onMove = (move: MouseEvent) => {
				if (!marquee) return;
				marquee = { ...marquee, x2: move.clientX - rect.left, y2: move.clientY - rect.top };
			};

			const onUp = () => {
				window.removeEventListener('mousemove', onMove);
				window.removeEventListener('mouseup', onUp);
				commitMarquee(node);
				// Cleared after the calendar has had its turn at the same release.
				setTimeout(() => (marqueeJustFinished = false), 0);
			};

			window.addEventListener('mousemove', onMove);
			window.addEventListener('mouseup', onUp);
		};

		node.addEventListener('mousedown', onMouseDown, { capture: true });
		return {
			destroy() {
				node.removeEventListener('mousedown', onMouseDown, { capture: true });
				node.removeEventListener('pointerdown', down);
				window.removeEventListener('pointerup', up);
				window.removeEventListener('pointercancel', up);
			}
		};
	}

	/** Every block the rectangle touched, by event id. */
	function commitMarquee(node: HTMLElement) {
		if (!marqueeRect) return;

		const base = node.getBoundingClientRect();
		const box = {
			left: base.left + marqueeRect.left,
			top: base.top + marqueeRect.top,
			right: base.left + marqueeRect.left + marqueeRect.width,
			bottom: base.top + marqueeRect.top + marqueeRect.height
		};

		// A click rather than a drag clears the selection, which is what
		// clicking empty space is expected to do.
		const isClick = marqueeRect.width < 4 && marqueeRect.height < 4;
		marquee = null;

		if (isClick) {
			selectedEventIds = new Set();
			return;
		}

		// Not a SvelteSet: this is built locally and assigned wholesale to
		// selectedEventIds, so reactivity comes from the assignment. Nothing ever
		// mutates a Set in place here.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const found = new Set<string>();
		for (const el of node.querySelectorAll<HTMLElement>('.ec-event')) {
			const r = el.getBoundingClientRect();
			const overlaps =
				r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
			if (!overlaps) continue;

			const id = el.dataset.ogEventId;
			if (id) found.add(id);
		}
		selectedEventIds = found;
	}

	/**
	 * The id event-calendar does not put in the DOM.
	 *
	 * `eventDidMount` is the only hook that sees both the event and its element,
	 * so the id is stamped there and read back when the rectangle needs to know
	 * what it touched.
	 */
	function stampEventId(info: {
		el: HTMLElement;
		event: { id: string | number; start: Date; end: Date };
	}) {
		info.el.dataset.ogEventId = String(info.event.id);
		// Re-applied here as well as in the effect below, because a block that
		// mounts after a selection was made would otherwise miss it.
		info.el.classList.toggle('og-selected', selectedEventIds.has(String(info.event.id)));
	}

	/*
	 * A block too short for a word is drawn differently, and the class says so.
	 *
	 * A fifteen-minute block at the default zoom is fifteen pixels tall. As a
	 * pale tinted pill with a three-pixel spine it read as a rendering
	 * artefact — a smudge on the seven o'clock line rather than the thing
	 * somebody put there. The treatment inverts below this size: no room for
	 * text means no contrast to protect, so the block goes solid and reads as
	 * a mark (`.og-event--tiny` in `layout.css`). Between the two, a block keeps
	 * its name in smaller type (`.og-event--small`).
	 *
	 * Decided here rather than in CSS because it depends on the zoom, which is
	 * this page's state, and computed from the duration rather than measured
	 * because at mount the element has not been laid out yet. Handed to the
	 * calendar as `eventClassNames`, so a zoom recomputes it; written onto the
	 * element at mount, it stayed whatever the zoom had been then.
	 */
	function sizeClasses(info: { event: { start: Date; end: Date } }): string[] {
		if (eventFitsText(info.event, slotHeight)) return [];
		return [eventFitsSmallText(info.event, slotHeight) ? 'og-event--small' : 'og-event--tiny'];
	}

	// The calendar owns these elements and re-renders them, so the selected
	// class is written onto the DOM rather than expressed in markup.
	$effect(() => {
		// Both dependencies are read before anything can return early: a guard
		// that skips the read means the effect is never re-run when it changes.
		const ids = selectedEventIds;
		const root = gridEl;
		if (!root) return;

		for (const el of root.querySelectorAll<HTMLElement>('.ec-event')) {
			const id = el.dataset.ogEventId;
			el.classList.toggle('og-selected', !!id && ids.has(id));
		}
	});

	/* ── Undo ──────────────────────────────────────────────────────────────────
	 *
	 * Every grid edit records how to put things back, and Ctrl-Z runs the last
	 * one. Inverse operations rather than snapshots: the page reloads from the
	 * server after each change, so a stored snapshot would be stale the moment
	 * anything else touched the same data, whereas "put block 7 back on Tuesday
	 * at 18:00" stays true.
	 *
	 * Deliberately bounded and in-memory. Undo here is for taking back the drag
	 * you just made, not a document history — persisting it would raise
	 * questions (whose undo? across devices?) that the feature does not need to
	 * answer.
	 */
	type UndoStep = { label: string; run: () => Promise<void> };

	const UNDO_LIMIT = 25;
	let undoStack: UndoStep[] = [];

	function pushUndo(step: UndoStep) {
		undoStack.push(step);
		if (undoStack.length > UNDO_LIMIT) undoStack.shift();
	}

	/** Restore a block to a known placement. */
	/**
	 * Write a rule into the fields the block form posts.
	 *
	 * The server rebuilds the rule from these fields rather than trusting a
	 * serialised string, so a drag has to speak the same language the form does.
	 */
	function setRecurrenceFields(body: FormData, r: Recurrence) {
		body.set('recurrenceKind', r.kind);
		if (r.kind === 'weeks' || r.kind === 'days') body.set('recurrenceInterval', String(r.interval));
		if (r.kind === 'monthly') body.set('recurrenceMonthDay', String(r.day));
		// The days ticked, one field each as the form posts them. Without them
		// the server reads an empty set as plain weekly, and a Monday-to-Friday
		// block moved an hour keeps only the Monday.
		if (r.kind === 'weekdays') {
			body.delete('recurrenceWeekday');
			for (const day of r.days) body.append('recurrenceWeekday', String(day));
		}
		// Every shape has a start date now, and a drag must not drop the one the
		// block already had — an anchorless rule posts an empty field and stays
		// anchorless rather than being given today.
		body.set('recurrenceAnchor', r.anchor ?? '');
	}

	function restorePlacement(
		kind: GridEventKind,
		source: Slot | Exceptional,
		placement: {
			weekday?: number;
			date?: string;
			startTime: string;
			durationMinutes: number;
			recurrence?: string | null;
		}
	): () => Promise<void> {
		// The identity fields are captured now, because by the time this runs the
		// block may no longer be in `data`.
		const identity = {
			mode: source.mode,
			categoryId: source.categoryId,
			activityId: source.activityId,
			label: source.label ?? ''
		};
		const id = source.id;

		return async () => {
			const body = new FormData();
			body.set('id', String(id));
			body.set('startTime', placement.startTime);
			body.set('durationMinutes', String(placement.durationMinutes));
			body.set('mode', identity.mode);
			if (identity.categoryId != null) body.set('categoryId', String(identity.categoryId));
			if (identity.activityId != null) body.set('activityId', String(identity.activityId));
			body.set('label', identity.label);
			if (kind === 'slot') {
				body.set('weekday', String(placement.weekday ?? 0));
				// Undoing a move of a non-weekly block has to put the anchor back
				// too, or the block returns to the right day on the wrong rhythm.
				const rule = parseRecurrence(placement.recurrence);
				if (rule.kind !== 'weekly') setRecurrenceFields(body, rule);
			} else body.set('date', placement.date ?? '');

			await postGridAction(
				kind === 'slot' ? 'update' : 'updateExceptional',
				body,
				'Could not undo that.'
			);
		};
	}

	async function undoLast() {
		const step = undoStack.pop();
		if (!step) {
			say(t('ui.nothingToUndo'));
			return;
		}

		await step.run();
		say(t('ui.undid', { label: step.label }));
		await invalidateAll();
	}

	/**
	 * Which month a six-week grid is showing.
	 *
	 * The grid starts on the first weekday on or before the first, so its first row can
	 * belong to the previous month; the fourth row never does.
	 */
	function monthLabel(from: string): string {
		return dayOf(`${shiftDay(from, 21)}T12:00:00`, now(), {
			day: undefined,
			month: 'long',
			year: 'numeric'
		});
	}

	function rangeHref(from: string | null): string {
		const parts: string[] = [`view=${viewMode}`];
		if (from) parts.push(`from=${from}`);
		parts.push(...listPart);
		return resolve(`/calendar/calendar?${parts.join('&')}`);
	}

	/*
	 * Stepping the week keeps the page where it is.
	 *
	 * Every arrow here is a navigation, and a navigation scrolls to the top by
	 * default — so somebody reading the afternoon, who presses forward to see
	 * the same hours next week, was thrown back to seven in the morning.
	 * Nothing about the page above the grid changed; only the grid did.
	 * `keepFocus` for the same reason: the arrow you pressed is the arrow you
	 * press again.
	 *
	 * What the grid does while the next week is fetched is `waiting` below.
	 */
	function goToRange(from: string | null) {
		// `rangeHref` is what calls `resolve`; the rule cannot see through it.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(rangeHref(from), { noScroll: true, keepFocus: true });
	}

	/*
	 * The grid dims while the week it is showing is being replaced.
	 *
	 * Now that the page holds still, a press that takes a moment looks like a
	 * press that did nothing: the arrow was the only thing that moved, and it
	 * moved back. A wash over the grid says the answer is on its way, and it
	 * is only over the grid because the grid is the only part that is about to
	 * change.
	 *
	 * Only for a navigation that stays on this page — leaving for another room
	 * is the shell's business and it has its own answer.
	 */
	const waiting = $derived(
		Boolean(navigating.to && navigating.to.url.pathname === page.url.pathname)
	);

	/**
	 * The window the next press wants, fetched before it is pressed.
	 *
	 * Every arrow here is a navigation, and a navigation is a round trip: the
	 * grid sat empty for the length of one every time somebody stepped a day.
	 * `preloadData` runs the same load ahead of time and SvelteKit hands the
	 * result to the navigation that follows.
	 *
	 * It remembers exactly **one** route, though — `load_cache` in its client
	 * runtime is a single slot, discarded the moment a different route is
	 * preloaded. So the first version of this, which fetched the two arrows
	 * and then three days either side, left only the last of the eight in the
	 * cache: −3 days, which no arrow goes to. Eight requests, and every press
	 * still waited for its own.
	 *
	 * One slot, so one guess, made at the moment the target is known instead
	 * of guessed: the pointer arriving on an arrow. That is most of the round
	 * trip on a desktop and the whole of the press on a phone, where
	 * `pointerenter` fires as the finger lands. `warm` below is what `PeriodNav`
	 * calls; the speculative one after it covers the keyboard, which has no
	 * hover to go on — forward, because that is the press people make.
	 *
	 * Not in the month view: a month is twelve times the data and is read
	 * rather than stepped through.
	 */
	function warm(direction: 'prev' | 'next' | 'now') {
		if (viewMode === 'month') return;
		const from =
			direction === 'now' ? null : direction === 'next' ? data.range.next : data.range.prev;
		if (direction !== 'now' && !from) return;
		void preloadData(rangeHref(from)).catch(() => {});
	}

	$effect(() => {
		if (viewMode === 'month') return;
		const on = data.range.next;
		if (!on) return;
		void preloadData(rangeHref(on)).catch(() => {});
	});

	function goToPrevWeek() {
		if (data.range.prev) goToRange(data.range.prev);
	}

	function goToNextWeek() {
		goToRange(data.range.next);
	}

	function goToToday() {
		goToRange(null);
	}

	function toggleSlotSelection(id: number) {
		if (selectedIds.has(id)) {
			selectedIds = new Set([...selectedIds].filter((x) => x !== id));
		} else {
			selectedIds = new Set([...selectedIds, id]);
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		// Before the input guard: Ctrl-Z is expected to work regardless of what
		// happens to hold focus, and the grid has no text field of its own.
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
			if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
			e.preventDefault();
			undoLast();
			return;
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			showCopyPanel = false;
			confirmingDelete = null;
			confirmingBulkDelete = false;
			multiselect = false;
			selectedIds = new Set();
			selectedEventIds = new Set();
			closeForm();
			(document.activeElement as HTMLElement)?.blur?.();
			return;
		}

		if (
			e.target instanceof HTMLInputElement ||
			e.target instanceof HTMLTextAreaElement ||
			e.target instanceof HTMLSelectElement
		)
			return;

		const action = getAction('/calendar/calendar', e);
		if (!action) {
			if (showCopyPanel) {
				return;
			}
			return;
		}
		e.preventDefault();

		if (action === 'toggle-list') {
			toggleList();
			return;
		}

		if (action === 'toggle-view') {
			// From what the buttons show rather than from the grid: pressing `g`
			// twice before the first load lands should step two views on, not
			// twice off the same one.
			{
				const shown = pendingView ?? viewMode;
				setView(shown === 'day' ? 'week' : shown === 'week' ? 'month' : 'day');
			}
			return;
		}

		if (action === 'zoom-in' || action === 'zoom-out' || action === 'zoom-reset') {
			// Zoom is a time-grid idea; a month has no hour to make taller.
			if (effectiveView === 'month') return;
			if (action === 'zoom-reset') setZoom(GRID_DEFAULT_ZOOM_INDEX);
			else setZoom(zoomIndex + (action === 'zoom-in' ? 1 : -1));
			return;
		}

		if (showCopyPanel) {
			return;
		}

		// As a list, j/k walk it and e opens the one under the cursor.
		if (agenda && (action === 'navigate-down' || action === 'navigate-up' || action === 'edit')) {
			const last = agendaItems.length - 1;
			if (action === 'edit') {
				if (agendaItems[agendaCursor]) openAgendaItem(agendaItems[agendaCursor]);
			} else if (last >= 0) {
				agendaCursor =
					action === 'navigate-down'
						? Math.min(agendaCursor + 1, last)
						: Math.max(agendaCursor - 1, 0);
			}
			return;
		}

		const slots = slotsOnSelectedDay();

		if (multiselect) {
			switch (action) {
				case 'toggle-multiselect':
					confirmingDelete = null;
					confirmingBulkDelete = false;
					multiselect = false;
					selectedIds = new Set();
					return;
				case 'toggle-select':
					if (slots.length > 0 && slots[selectedIndex]) {
						toggleSlotSelection(slots[selectedIndex].id);
					}
					return;
				case 'delete-selected':
					if (selectedIds.size > 0) {
						if (confirmingBulkDelete) {
							const form = document.getElementById('bulk-delete-form');
							if (form instanceof HTMLFormElement) form.requestSubmit();
							confirmingBulkDelete = false;
						} else {
							confirmingBulkDelete = true;
						}
					}
					return;
				case 'copy-to-days':
					if (selectedIds.size > 0) {
						showCopyPanel = true;
						copyTargetDays = new Set();
					}
					return;
				case 'prev-day':
					confirmingDelete = null;
					confirmingBulkDelete = false;
					selectedOffset = Math.max(selectedOffset - 1, 0);
					selectedIndex = 0;
					return;
				case 'next-day':
					confirmingDelete = null;
					confirmingBulkDelete = false;
					selectedOffset = Math.min(selectedOffset + 1, data.range.days.length - 1);
					selectedIndex = 0;
					return;
				case 'navigate-down':
					confirmingDelete = null;
					confirmingBulkDelete = false;
					if (slots.length > 0) {
						selectedIndex = Math.min(selectedIndex + 1, slots.length - 1);
					}
					return;
				case 'navigate-up':
					confirmingDelete = null;
					confirmingBulkDelete = false;
					if (slots.length > 0) {
						selectedIndex = Math.max(selectedIndex - 1, 0);
					}
					return;
			}
			return;
		}

		switch (action) {
			case 'prev-week':
				goToPrevWeek();
				break;
			case 'next-week':
				goToNextWeek();
				break;
			case 'toggle-multiselect':
				multiselect = true;
				break;
			case 'prev-day':
				confirmingDelete = null;
				confirmingBulkDelete = false;
				selectedOffset = Math.max(selectedOffset - 1, 0);
				selectedIndex = 0;
				break;
			case 'next-day':
				confirmingDelete = null;
				confirmingBulkDelete = false;
				selectedOffset = Math.min(selectedOffset + 1, data.range.days.length - 1);
				selectedIndex = 0;
				break;
			case 'navigate-down':
				confirmingDelete = null;
				confirmingBulkDelete = false;
				if (slots.length > 0) {
					selectedIndex = Math.min(selectedIndex + 1, slots.length - 1);
				}
				break;
			case 'navigate-up':
				confirmingDelete = null;
				confirmingBulkDelete = false;
				if (slots.length > 0) {
					selectedIndex = Math.max(selectedIndex - 1, 0);
				}
				break;
			case 'edit':
				if (slots.length > 0 && slots[selectedIndex]) {
					startEdit(slots[selectedIndex]);
				}
				break;
			case 'toggle-active':
				if (slots.length > 0 && slots[selectedIndex]) {
					const form = document.getElementById(`toggle-form-${slots[selectedIndex].id}`);
					if (form instanceof HTMLFormElement) form.requestSubmit();
				}
				break;
			case 'delete':
				if (slots.length > 0 && slots[selectedIndex]) {
					const slot = slots[selectedIndex];
					const key = `slot-${slot.id}`;
					if (confirmingDelete === key) {
						const form = document.getElementById(`delete-form-${slot.id}`);
						if (form instanceof HTMLFormElement) form.requestSubmit();
						confirmingDelete = null;
					} else {
						confirmingDelete = key;
					}
				}
				break;
			case 'new':
				startNew();
				break;
			case 'new-exceptional':
				startNew('once');
				break;
		}
	}

	// The block currently open in the form, whichever kind it is. Only the fields
	// both kinds share are read through this; the day/date field is rendered from
	// `formWeekday` / `formDate` instead.
	/**
	 * How long before this block starts to be reminded, while the form is open.
	 *
	 * Its own state rather than a plain `value=` because the chips write into
	 * it: they are shortcuts for typing a number, not a separate control with a
	 * separate answer. Reset from the block whenever the editor opens on a
	 * different one.
	 */
	let remindLead: number | string = $state(0);
	/** The block's reminders past the first; see `RemindLead`. */
	let moreLeads = $state<number[]>([]);
	const leadsOfBlock = (kind: 'slot' | 'oneoff', id: number) =>
		(data.blockLeads ?? [])
			.filter((one: { kind: string; id: number }) => one.kind === kind && one.id === id)
			.map((one: { lead: number }) => one.lead);

	/** "30 min", "1 h", "Not at all" — the chips, in the fewest words. */

	const formAction = $derived.by(() => {
		if (slotMode === 'task' && editingKind === null) return '?/scheduleTodo';
		if (editingKind === 'slot') return '?/update';
		if (editingKind === 'exceptional') return '?/updateExceptional';
		return repeat === 'once' ? '?/createExceptional' : '?/create';
	});

	function setView(mode: PlanView) {
		// The button, not the grid. `viewMode` follows `data.view` when the load
		// lands, so nothing is drawn against data that does not match it.
		pendingView = mode;
		const parts: string[] = [`view=${mode}`];
		if (!data.range.isCurrent) parts.push(`from=${data.range.from}`);
		parts.push(...listPart);
		goto(resolve(`/calendar/calendar?${parts.join('&')}`), {
			replaceState: true,
			keepFocus: true,
			noScroll: true
		});
	}

	/**
	 * Occurrences skipped on the day the grid is showing them.
	 *
	 * Split by reason: a skip stays visible and greyed so it can be put back, a
	 * move is hidden because its replacement is already on screen and showing
	 * both makes one block look like two.
	 */
	/**
	 * Skipped and moved occurrences, each named by its block and its own date.
	 *
	 * These used to be sets of block ids, matched against the one date in the
	 * window that shared the block's weekday. A block that comes back every two
	 * days has four occurrences in a week, so skipping the Wednesday one either
	 * did nothing or greyed out all four — and moving one hid the lot.
	 */
	const suppressedKeys = $derived(
		new Set<string>(
			data.suppressions
				.filter((sup: { movedToId: number | null }) => sup.movedToId === null)
				.map((sup: { slotId: number; date: string }) => occurrenceKey(sup.slotId, sup.date))
		)
	);

	/** Moved away from its own date — drawn at its new time instead. */
	const movedKeys = $derived(
		new Set<string>(
			data.suppressions
				.filter((sup: { movedToId: number | null }) => sup.movedToId !== null)
				.map((sup: { slotId: number; date: string }) => occurrenceKey(sup.slotId, sup.date))
		)
	);

	/**
	 * Every date on screen, offered to every block's own rhythm.
	 *
	 * The week and day views used to hand this the window's first date alone
	 * and let it work out the seven — which was fine while every repeating
	 * block was weekly, and drew "every two days" once. A rule can land on a
	 * date more than once a week, or on none of them, so the only question that
	 * can be answered is "does it fall on this day", asked of each day the
	 * calendar is actually rendering.
	 */
	const windowDates = $derived(data.range.days.map((d: { date: string }) => d.date));

	/**
	 * The block the open form is describing, as the grid would draw it.
	 *
	 * A block form is a page of fields about a rectangle you cannot see, and
	 * "every third day from the 8th, 45 minutes" is a sentence nobody can
	 * picture. So while the form is open the grid shows what pressing Save
	 * would leave behind — on the dates on screen and no further, because the
	 * question is what this week looks like, not what the rule does forever.
	 *
	 * Editing an existing block hides the block itself, so the grid shows the
	 * would-be state rather than the before and the after at once.
	 */
	const previewSlot = $derived.by(() => {
		if (!showForm) return null;
		const activityId = activityChoice === NEW_ACTIVITY ? null : Number(activityChoice);
		const activity = data.activities.find((a: { id: number }) => a.id === activityId);
		const workout = data.workouts.find((w: { id: number }) => w.id === formWorkoutId);
		// A todo being given a time is drawn as what it will become: its title,
		// in its category's colour.
		const todo = slotMode === 'task' ? data.todos.find((one) => one.id === formTodoId) : undefined;
		return {
			// A preview is not a block, so it gets an id no block can have and
			// nothing that reads an id can mistake it for one.
			id: -1,
			weekday: formWeekday,
			startTime: formStartTime,
			durationMinutes: Number(formDuration) || 0,
			mode: slotMode === 'task' ? ('category' as const) : slotMode,
			categoryId: todo ? todo.categoryId : slotMode === 'category' ? formCategoryId : null,
			activityId,
			activityCategoryId:
				activity?.categoryId ?? (activityChoice === NEW_ACTIVITY ? newActivityCategoryId : null),
			// A name typed for an activity that does not exist yet is drawn too:
			// the block will wear it once saved, not the notes under it.
			activityName:
				activity?.name ?? (activityChoice === NEW_ACTIVITY ? newActivityName || null : null),
			workoutId: formWorkoutId,
			workoutName: workout?.title ?? null,
			label: todo ? todo.title : formLabel,
			active: true,
			recurrence: serialiseRecurrence(formRecurrence)
		};
	});

	/** The rule the form's controls currently describe. */
	const formRecurrence = $derived.by((): Recurrence => {
		if (recurrenceKind === 'weeks' || recurrenceKind === 'days') {
			return parseRecurrence(`${recurrenceKind}:${recurrenceInterval}:${recurrenceAnchor}`);
		}
		if (recurrenceKind === 'monthly') {
			return parseRecurrence(`monthly:${recurrenceMonthDay}:${recurrenceAnchor}`);
		}
		if (recurrenceKind === 'weekdays') {
			return parseRecurrence(`weekdays:${recurrenceDays.join(',')}:${recurrenceAnchor}`);
		}
		return parseRecurrence(`weekly:${recurrenceAnchor}`);
	});

	$effect(() => {
		if (showForm) pressedAt = null;
	});

	const previewEvents = $derived.by(() => {
		const pressed = pressedAt;
		if (pressed && !showForm) {
			const start = new Date(`${pressed.date}T${pressed.startTime}:00`);
			return [
				{
					id: 'preview:press',
					start,
					end: new Date(start.getTime() + NEW_BLOCK_DURATION_MINUTES * 60_000),
					title: '',
					editable: false,
					classNames: ['og-event--preview'],
					extendedProps: { kind: 'preview', preview: true }
				}
			];
		}
		const slot = previewSlot;
		if (!slot || slot.durationMinutes <= 0 || !/^\d{2}:\d{2}/.test(slot.startTime)) return [];
		/*
		 * A one-off is a date, not a rhythm.
		 *
		 * This used to build it through the repeating path, which asks a
		 * recurrence rule whether the date qualifies — and a one-off carries a
		 * weekday nobody sets, so the answer was "only on Mondays". Every other
		 * day of the week it drew nothing, and because the block being edited
		 * gives way to its preview, editing a one-off made it disappear.
		 */
		const events =
			repeat === 'once'
				? windowDates.includes(formDate)
					? buildExceptionalEvents([{ ...slot, date: formDate, id: slot.id }], data.categories)
					: []
				: buildSlotEventsForDates([slot], windowDates, data.categories);
		return events.map((e, i) => ({
			...e,
			// Its own ids, so the calendar keeps them apart from each other and
			// from anything real.
			id: `preview:${i}`,
			editable: false,
			// Drawn behind, and not in anybody's way: the point is to see it
			// against what is already there.
			classNames: [...(e.classNames ?? []), 'og-event--preview'],
			extendedProps: {
				...(e.extendedProps ?? {}),
				preview: true,
				// Standing in for a real block means standing in for everything
				// about it, its tick in the corner included — the preview is what
				// that block would look like, and it has already been done today.
				...(editingBlockId !== null
					? { kind: editingKind, refId: editingBlockId }
					: { kind: 'preview' })
			}
		}));
	});

	/**
	 * Bring the preview into view when the hour it is at changes.
	 *
	 * A preview of an evening while the grid is showing the morning is no
	 * preview at all. The calendar's own `scrollTime` only applies when a view
	 * is built, so this scrolls the drawn block instead — and only on the time
	 * changing, so it never fights somebody scrolling the grid themselves while
	 * the form is open.
	 */
	$effect(() => {
		const at = formStartTime;
		if (!showForm || !/^\d{2}:\d{2}$/.test(at)) return;
		// The calendar draws its events on its own schedule, a frame or two
		// after the state that caused them settles, so this waits for the box
		// to exist rather than assuming it does.
		let tries = 0;
		const look = () => {
			if (bringPreviewIntoView() || ++tries > 20) return;
			requestAnimationFrame(look);
		};
		void tick().then(() => requestAnimationFrame(look));
	});

	/**
	 * The grid's own scrollbar, and nothing else's.
	 *
	 * `scrollIntoView` walks up every scrollable ancestor, so it scrolled the
	 * page as well and opening the form jumped the whole screen. This moves the
	 * one box that holds the hours, and only when the preview is outside it.
	 */
	function bringPreviewIntoView(): boolean {
		const el = gridEl?.querySelector('.og-event--preview');
		if (!(el instanceof HTMLElement)) return false;

		let scroller: HTMLElement | null = el.parentElement;
		while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1) {
			scroller = scroller === gridEl ? null : scroller.parentElement;
		}
		if (!scroller) return true;

		const seen = scroller.getBoundingClientRect();
		const mine = el.getBoundingClientRect();
		if (mine.top >= seen.top && mine.bottom <= seen.bottom) return true;
		scroller.scrollTo({
			top: scroller.scrollTop + mine.top - seen.top - (seen.height - mine.height) / 2,
			behavior: 'smooth'
		});
		return true;
	}

	/** The block being edited, hidden while its own preview stands in for it. */
	const previewedSlotId = $derived(showForm && editingKind === 'slot' ? editingBlockId : null);
	const previewedExceptionalId = $derived(
		showForm && editingKind === 'exceptional' ? editingBlockId : null
	);

	const gridEvents = $derived([
		...buildSlotEventsForDates(
			previewedSlotId === null
				? data.slots
				: data.slots.filter((s: Slot) => s.id !== previewedSlotId),
			windowDates,
			data.categories,
			{ suppressed: suppressedKeys, moved: movedKeys }
		),
		...buildExceptionalEvents(
			previewedExceptionalId === null
				? data.exceptionals
				: data.exceptionals.filter((e: Exceptional) => e.id !== previewedExceptionalId),
			data.categories
		),
		// Somebody else's meetings, drawn where they get in the way and immovable
		// because they are not ours to move.
		...buildSubscribedEvents(data.subscribed),
		...buildBillEvents(data.billsDue, SECTION_COLORS.finance),
		...buildTaskDayEvents(data.datedTodos ?? []),
		...buildReminderEvents(data.reminders, SECTION_COLORS.planner),
		...previewEvents
	]);

	/**
	 * What became of a block on a day that has been.
	 *
	 * The server hands over one key per occurrence; this is the lookup the grid
	 * calls while drawing. A day still ahead has no answer and gets no mark —
	 * an empty box on every block of next week would say something false about
	 * a week nobody has had yet.
	 */
	/*
	 * The phone's week as a list: every day on screen, and what it holds in
	 * time order, read from the same events the grid would draw.
	 */
	type AgendaItem = {
		id: string;
		kind: string;
		refId: number;
		title: string;
		when: string;
		category: string;
		color: string | null;
		notebook: string;
		inactive: boolean;
		mark: 'done' | 'undone' | null;
		/** Whether pressing it does anything: blocks and bills do. */
		opens: boolean;
		event: { id: string | number; start: Date; extendedProps?: Record<string, unknown> };
	};

	/** The hue a block event carries, from the inline style `blockHue` wrote. */
	function hueOf(styles: unknown): string | null {
		const first = Array.isArray(styles) ? String(styles[0] ?? '') : '';
		const found = /^--block:(#[0-9a-f]{3,8})$/i.exec(first.trim());
		return found ? found[1] : null;
	}

	const agendaDays = $derived.by(() => {
		if (!agenda) return [];
		const twelve = wantsTwelveHour(now());
		const clock = (d: Date) => timeOf(d, now(), { hour12: twelve });
		// A month's grid starts and ends in its neighbours; its list is the month.
		const month = data.range.month.slice(0, 7);
		const days = data.range.days.filter(
			(day: { date: string }) => effectiveView !== 'month' || day.date.startsWith(month)
		);
		return days.map((day: { date: string; isToday: boolean }) => {
			const events = gridEvents
				.filter((e) => fallsOn(e, day.date))
				.filter((e) => !String(e.id ?? '').startsWith('preview:'))
				.sort((a, b) => (a.start as Date).getTime() - (b.start as Date).getTime())
				.map((e): AgendaItem => {
					const props = (e.extendedProps ?? {}) as Record<string, unknown>;
					const kind = String(props.kind ?? '');
					const refId = typeof props.refId === 'number' ? props.refId : 0;
					const start = e.start as Date;
					const end = e.end as Date;
					const block = kind === 'slot' || kind === 'exceptional';
					return {
						id: String(e.id),
						kind,
						refId,
						title: String(e.title ?? ''),
						when: e.allDay ? t('tasks.plan.allDay') : `${clock(start)} – ${clock(end)}`,
						category:
							kind === 'subscribed'
								? String(props.feedName ?? '')
								: String(props.categoryName ?? ''),
						color: kind === 'subscribed' ? String(e.textColor ?? '') || null : hueOf(e.styles),
						notebook: String(props.notebookTitle ?? ''),
						inactive: (e.classNames ?? []).includes('og-event--inactive'),
						mark: block ? markOf(kind, refId, day.date) : null,
						opens: block || kind === 'bill' || kind === 'reminder' || kind === 'task',
						event: { id: e.id as string, start, extendedProps: props }
					};
				});
			return {
				date: day.date,
				isToday: day.isToday,
				label: dayOf(day.date, now(), { weekday: 'short' }),
				events
			};
		});
	});

	/** The keyboard's place in the list, counted across every day. */
	let agendaCursor = $state(-1);

	function agendaFlatIndex(dayIndex: number, i: number): number {
		let n = i;
		for (let d = 0; d < dayIndex; d++) n += agendaDays[d].events.length;
		return n;
	}

	const agendaItems = $derived(agendaDays.flatMap((day) => day.events));

	function openAgendaItem(item: AgendaItem) {
		if (!item.opens) return;
		handleEventClick({ event: item.event });
	}

	/** A day's own time grid, where a block is drawn out or a todo placed. */
	function openDay(date: string) {
		pendingView = 'day';
		goto(resolve(`/calendar/calendar?view=day&from=${date}`), { keepFocus: true, noScroll: true });
	}

	/** Marks changed here and not yet reloaded — drawn at once. */
	let markedHere = $state<Record<string, 'done' | 'undone'>>({});
	$effect(() => {
		// A reload carries the server's answer; what was held here is spent.
		if (data.marks) markedHere = {};
	});

	const markKey = (kind: string, refId: number, date: string) =>
		`${kind === 'exceptional' ? 'x' : 's'}${refId}|${date}`;

	/*
	 * A closure rebuilt when either answer changes, so the grid is handed a new
	 * one and redraws its corners.
	 */
	const markOf = $derived.by(() => {
		const marks = { ...data.marks, ...markedHere };
		const today = data.today;
		return (kind: string, refId: number, date: string): 'done' | 'undone' | null =>
			date > today ? null : (marks[markKey(kind, refId, date)] ?? null);
	});

	/**
	 * Tick a block off for a day, or take the tick back, from the block itself.
	 *
	 * The corner mark is a control: the press changes it on screen and one
	 * write follows. The reload only corrects it if the server disagreed.
	 */
	async function toggleMark(kind: string, refId: number, date: string) {
		const key = markKey(kind, refId, date);
		const next = markOf(kind, refId, date) === 'done' ? 'undone' : 'done';
		markedHere = { ...markedHere, [key]: next };
		const body = new FormData();
		body.set('kind', kind);
		body.set('refId', String(refId));
		body.set('date', date);
		body.set('status', next === 'done' ? 'done' : 'todo');
		const ok = await postGridAction('setStatus', body, t('errors.unexpected'));
		if (!ok) {
			markedHere = Object.fromEntries(Object.entries(markedHere).filter(([k]) => k !== key));
			return;
		}
		await invalidateAll();
	}

	/*
	 * The hours the account asked for in Preferences, widened to hold whatever
	 * is actually on the grid — see `windowForEvents`. A block above the first
	 * line does not scroll off the top; it vanishes, and the day reads as free.
	 *
	 * The geometry the drop target reads back has to agree with what the
	 * calendar was told to draw, which is why both come from here.
	 */
	const gridWindow = $derived(windowForEvents(data.gridHours, gridEvents));
	const gridMinTime = $derived(hourToTime(gridWindow.start));
	const gridMaxTime = $derived(hourToTime(gridWindow.end));

	/**
	 * The month a six-week window belongs to.
	 *
	 * The window starts on the first weekday on or before the first, so its own first
	 * date can be in the previous month — handing that to the calendar renders
	 * the wrong month. Three weeks in is always the right one.
	 */
	const monthAnchor = $derived(shiftDay(data.range.from, 21));

	const gridOptions = $derived({
		...baseGridOptions(effectiveView === 'month' ? monthAnchor : gridFrom, {
			minTime: gridMinTime,
			maxTime: gridMaxTime,
			slotHeight,
			days: gridDays,
			month: effectiveView === 'month',
			narrow: narrowScreen,
			today: data.today,
			markOf: markOf,
			locale: t.locale,
			twelveHour: wantsTwelveHour(now()),
			notebookGlyph: ICONS.notebook,
			alarmGlyph: ICONS.alarm,
			markLabels: {
				done: (title) => t('tasks.plan.putBlockBackToPending', { title }),
				undone: (title) => t('tasks.plan.markBlockAsDone', { title })
			},
			firstDay: (data.weekFirstDay + 1) % 7,
			allDay: gridEvents.some((e) => e.allDay),
			allDayLabel: t('tasks.plan.allDay')
		}),
		height: narrowScreen && effectiveView !== 'month' && !fullscreen ? 'auto' : '100%',
		// The account's clock, not the browser's: see `gridTimeZone`.
		timeZone: gridTimeZone(now().tz),
		events: floatingEvents(gridEvents),
		editable: true,
		selectable: true,
		eventClick: handleEventClick,
		eventDrop: handleEventDrop,
		eventResize: handleEventResize,
		select: handleGridSelect,
		eventDidMount: stampEventId,
		eventClassNames: sizeClasses,
		eventMouseEnter: showHover,
		eventMouseLeave: () => (hovered = null),
		eventDragStart: () => (hovered = null),
		eventResizeStart: () => (hovered = null)
	});

	/**
	 * A bill on the grid, ticked.
	 *
	 * The gesture is the same one that finishes a block, and the consequence is
	 * the money side: the bill is marked paid for that period, at the amount it
	 * expected. Clicking a paid one takes it back. Anything that wants a
	 * different amount is the Bills page's business, not the week's.
	 */
	async function payBillFromGrid(billId: number, period: string, paid: boolean) {
		const body = new FormData();
		body.set('id', String(billId));
		body.set('period', period);
		await fetch(`/finance/bills?/${paid ? 'unpay' : 'pay'}`, {
			method: 'POST',
			headers: { 'x-sveltekit-action': 'true' },
			body
		});
		await invalidateAll();
	}

	function handleEventClick(info: {
		event: { id: string | number; start: Date; extendedProps?: Record<string, unknown> };
		jsEvent?: Calendar.DomEvent;
	}) {
		const props = info.event.extendedProps ?? {};
		// The corner mark is its own control: it ticks, it does not open.
		const target = (info.jsEvent as { target?: EventTarget | null } | undefined)?.target;
		if (
			target instanceof Element &&
			target.closest('.ec-event-mark') &&
			(props.kind === 'slot' || props.kind === 'exceptional') &&
			typeof props.refId === 'number'
		) {
			void toggleMark(String(props.kind), props.refId, localDay(info.event.start));
			return;
		}
		if (props.kind === 'bill') {
			void payBillFromGrid(Number(props.billId), String(props.period), Boolean(props.paid));
			return;
		}
		// A task on a day opens in its own room's editor.
		if (props.kind === 'task') {
			const where = linkTo({ kind: 'todo', id: Number(props.refId) });
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			if (where) void goto(where);
			return;
		}
		// Changed where its sound is chosen, which this page knows nothing about.
		if (props.kind === 'reminder') {
			const where = linkTo({ kind: 'reminder', id: Number(props.refId) });
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			if (where) void goto(where);
			return;
		}
		const decoded = decodeEventId(info.event.id);
		if (!decoded) return;
		if (decoded.kind === 'slot') {
			const slot = findSlot(decoded.refId);
			if (!slot) return;
			// The occurrence that was clicked is what "skip this day" acts on.
			selectOffsetForDate(localDay(info.event.start));
			startEdit(slot);
		} else {
			const exc = findExceptional(decoded.refId);
			if (exc) startEditExceptional(exc);
		}
	}

	function handleGridSelect(info: {
		start: Date;
		end: Date;
		jsEvent?: Calendar.DomEvent | Modifiers;
	}) {
		// A shift-drag is a selection rectangle, not "create a block here".
		// The calendar starts its own drag from a pointer event this code cannot
		// always intercept first, so the intent is re-checked at the end.
		if (modifiers(info.jsEvent).shiftKey || marqueeJustFinished) {
			// It made the selection regardless, and nothing is about to open that
			// would take it off the screen again — so it would sit there as a box
			// with a time on it and nothing in it until the page was reloaded.
			calendar?.unselect?.();
			return;
		}

		const placement = placementFromDates(info.start, info.end);
		selectOffsetForDate(localDay(info.start));
		prefillTime = placement.startTime;
		startNew(
			repeat,
			localDay(info.start),
			isPhone() ? NEW_BLOCK_DURATION_MINUTES : placement.durationMinutes
		);
		tick().then(() => createFormEl?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
	}

	/** Fields that identify what a block *is*, as opposed to where it sits. */
	function setIdentityFields(body: FormData, source: Slot | Exceptional) {
		body.set('mode', source.mode);
		if (source.categoryId != null) body.set('categoryId', String(source.categoryId));
		if (source.activityId != null) body.set('activityId', String(source.activityId));
		body.set('label', source.label ?? '');
	}

	/*
	 * A refused form, said as a toast.
	 *
	 * It was a banner above the grid, which is where nobody is looking: the
	 * press was in the block editor at the side, or on a block halfway down the
	 * week. The editor still shows its own refusal beside the fields, so that
	 * one is not said twice. Each answer is said once — reopening the editor
	 * must not repeat an old one.
	 */
	let formSaid: unknown = null;
	$effect(() => {
		const answer = form as { message?: string } | null;
		if (!answer?.message || answer === formSaid) return;
		formSaid = answer;
		if (!untrack(() => showForm)) notify.error(answer.message);
	});

	/** A write the grid makes itself; a refusal is said as a toast. */
	async function postGridAction(
		action: string,
		body: FormData,
		fallbackMessage: string
	): Promise<Record<string, unknown> | null> {
		try {
			const res = await fetch(`${location.pathname}?/${action}`, {
				method: 'POST',
				headers: { 'x-sveltekit-action': 'true' },
				body
			});
			const result = deserialize(await res.text());
			if (result.type === 'failure' || result.type === 'error') {
				notify.error(
					(result.type === 'failure' && (result.data?.message as string)) || fallbackMessage
				);
				return null;
			}
			return result.type === 'success' ? ((result.data as Record<string, unknown>) ?? {}) : {};
		} catch {
			notify.error(fallbackMessage);
			return null;
		}
	}

	/**
	 * The keys held down during a drag.
	 *
	 * The calendar types `jsEvent` as any DOM event, and most members of that
	 * union have no modifier keys on them — so they are read through here rather
	 * than off the union, in the one place that has to know it is a mouse event.
	 */
	type Modifiers = { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean };

	const modifiers = (e: Calendar.DomEvent | Modifiers | undefined): Modifiers =>
		(e ?? {}) as Modifiers;

	/**
	 * What a drag or a resize hands back.
	 *
	 * The part of the calendar's info object this page uses, stated rather than
	 * imported whole, because these handlers are also called with objects the
	 * page builds itself when a selection moves.
	 */
	type DragInfo = {
		event: { id: string | number; start: Date; end: Date };
		revert: () => void;
		oldEvent?: { start: Date };
		jsEvent?: Calendar.DomEvent | Modifiers;
	};
	let pendingDrop: DragInfo | null = null;
	let showDropChoice = $state(false);

	function cancelDrop() {
		pendingDrop?.revert();
		pendingDrop = null;
		showDropChoice = false;
	}

	async function chooseDrop(copy: boolean) {
		const info = pendingDrop;
		pendingDrop = null;
		showDropChoice = false;
		if (!info) return;
		if (copy) await duplicateBlock(info);
		else await handleEventPersist(info);
	}

	async function handleEventDrop(info: DragInfo) {
		const keys = modifiers(info.jsEvent);
		if (keys.ctrlKey || keys.metaKey) {
			await duplicateBlock(info);
			return;
		}
		// Alt moves this occurrence only, leaving the recurring block where it is.
		if (keys.altKey) {
			await detachOccurrence(info);
			return;
		}

		// Dragging one of a selected set moves the set.
		const draggedId = String(info.event.id);
		if (selectedEventIds.size > 1 && selectedEventIds.has(draggedId)) {
			await moveSelection(info);
			return;
		}

		// A mouse has Ctrl for a copy, so a plain drag is a move and nothing is
		// asked. A finger has no modifier to hold, so it is asked which.
		if (!draggedByFinger(info.jsEvent)) {
			await handleEventPersist(info);
			return;
		}
		pendingDrop = info;
		showDropChoice = true;
	}

	/** Whether a drag was made by touch: the event says so, or the device does. */
	function draggedByFinger(e: DragInfo['jsEvent']): boolean {
		const kind = (e as { pointerType?: string } | undefined)?.pointerType;
		return kind ? kind === 'touch' : isTouch();
	}

	/**
	 * Move every selected block by the amount the dragged one moved.
	 *
	 * The delta is taken from the dragged block rather than from the pointer, so
	 * the whole group lands on the same gridlines the calendar already snapped
	 * that one to.
	 */
	async function moveSelection(info: DragInfo) {
		if (!info.oldEvent) {
			await handleEventPersist(info);
			return;
		}

		const deltaMs = info.event.start.getTime() - info.oldEvent.start.getTime();
		// The calendar has already drawn the dragged one where it belongs; the
		// rest arrive from the server, so put it back and let the reload speak.
		info.revert();

		if (deltaMs === 0) return;

		let failed = 0;
		const restores: (() => Promise<void>)[] = [];

		for (const id of selectedEventIds) {
			const decoded = decodeEventId(id);
			if (!decoded) continue;

			const source =
				decoded.kind === 'slot' ? findSlot(decoded.refId) : findExceptional(decoded.refId);
			if (!source) continue;

			// Where this block currently sits, as a real instant, so the delta can
			// carry it across midnight or into another day correctly.
			// A scratch value used to compute one new time and then discarded —
			// nothing reads it reactively.
			const currentDate =
				decoded.kind === 'slot'
					? weekdayToDate(data.range.from, (source as Slot).weekday)
					: // eslint-disable-next-line svelte/prefer-svelte-reactivity
						new Date(`${(source as Exceptional).date}T00:00:00`);
			const [hh, mm] = source.startTime.split(':').map(Number);
			currentDate.setHours(hh, mm, 0, 0);

			const moved = new Date(currentDate.getTime() + deltaMs);
			const placement = placementFromDates(
				moved,
				new Date(moved.getTime() + source.durationMinutes * 60_000)
			);

			restores.push(
				restorePlacement(decoded.kind, source, {
					weekday: decoded.kind === 'slot' ? (source as Slot).weekday : undefined,
					date: decoded.kind === 'slot' ? undefined : (source as Exceptional).date,
					startTime: source.startTime,
					durationMinutes: source.durationMinutes,
					recurrence: decoded.kind === 'slot' ? (source as Slot).recurrence : undefined
				})
			);

			const body = new FormData();
			body.set('id', String(source.id));
			body.set('startTime', placement.startTime);
			body.set('durationMinutes', String(source.durationMinutes));
			setIdentityFields(body, source);
			if (decoded.kind === 'slot') {
				body.set('weekday', String(placement.weekday));
				const rule = parseRecurrence((source as Slot).recurrence);
				if (rule.kind !== 'weekly') setRecurrenceFields(body, reanchor(rule, moved));
			} else body.set('date', localDay(moved));

			const result = await postGridAction(
				decoded.kind === 'slot' ? 'update' : 'updateExceptional',
				body,
				'Failed to move the selection.'
			);
			if (!result) failed++;
		}

		// One entry for the whole group, so Ctrl-Z undoes the gesture rather than
		// one block of it.
		pushUndo({
			label: `move ${restores.length} blocks`,
			run: async () => {
				for (const restore of restores) await restore();
			}
		});

		if (failed > 0) notify.error(`${failed} block(s) could not be moved.`);
		// The selection survives the move: nudging a group into place usually
		// takes more than one drag, and reselecting between each is the tedious
		// part of doing it by hand.
		await invalidateAll();
	}

	async function handleEventResize(info: DragInfo) {
		// Alt retimes this occurrence only, leaving the recurring block's own
		// hours alone — the same bargain alt-drag makes, for the other edge.
		if (modifiers(info.jsEvent).altKey) {
			await detachOccurrence(info);
			return;
		}

		await handleEventPersist(info);
	}

	/**
	 * Give a single occurrence of a recurring block its own time.
	 *
	 * The block keeps its schedule; this week's instance of it moves or changes
	 * length. The server models that as a skip on the original date plus a
	 * one-off at the new time, so the grid shows exactly one of them and both
	 * halves stay undoable. Drag and resize differ only in which edge moved,
	 * and both arrive here as a start and an end.
	 *
	 * A one-off has no recurrence to diverge from, so alt on one is just an edit.
	 */
	async function detachOccurrence(info: DragInfo) {
		const decoded = decodeEventId(info.event.id);
		if (!decoded) {
			info.revert();
			return;
		}

		if (decoded.kind !== 'slot') {
			await handleEventPersist(info);
			return;
		}

		const slot = findSlot(decoded.refId);
		if (!slot) {
			info.revert();
			return;
		}

		const placement = placementFromDates(info.event.start, info.event.end);
		const toDate = localDay(info.event.start);

		// Where the occurrence was before the drag. Taken from the event rather
		// than derived from the slot's weekday: with non-weekly recurrence a
		// block can appear on several dates in the window, and only the calendar
		// knows which one was picked up.
		const fromDate = info.oldEvent
			? localDay(info.oldEvent.start)
			: localDay(weekdayToDate(data.range.from, slot.weekday));

		// The original disappears and a one-off appears; both arrive from the
		// server rather than being guessed at here.
		info.revert();

		const body = new FormData();
		body.set('slotId', String(slot.id));
		body.set('fromDate', fromDate);
		body.set('date', toDate);
		body.set('startTime', placement.startTime);
		body.set('durationMinutes', String(placement.durationMinutes));

		const result = await postGridAction('moveOccurrence', body, 'Failed to move this occurrence.');
		if (!result) return;

		await invalidateAll();
	}

	async function duplicateBlock(info: DragInfo) {
		const decoded = decodeEventId(info.event.id);
		const placement = placementFromDates(info.event.start, info.event.end);
		const date = localDay(info.event.start);
		// The dragged copy is only a gesture; the original stays put and the new
		// block arrives from the server.
		info.revert();
		if (!decoded) return;

		const source =
			decoded.kind === 'slot' ? findSlot(decoded.refId) : findExceptional(decoded.refId);
		if (!source) return;

		const body = new FormData();
		body.set('startTime', placement.startTime);
		body.set('durationMinutes', String(placement.durationMinutes));
		setIdentityFields(body, source);
		// A copy of a fortnightly block is another fortnightly block. `create`
		// always reads a rule from the form and defaults to weekly, so saying
		// nothing here would quietly turn every duplicate into a weekly one.
		let copiedRule: Recurrence | null = null;
		if (decoded.kind === 'slot') {
			body.set('weekday', String(placement.weekday));
			copiedRule = reanchor(parseRecurrence((source as Slot).recurrence), info.event.start);
			setRecurrenceFields(body, copiedRule);
		} else body.set('date', date);

		const data_ = await postGridAction(
			decoded.kind === 'slot' ? 'create' : 'createExceptional',
			body,
			'Failed to duplicate block.'
		);
		if (!data_) return;

		const newId = data_.id as number | undefined;
		if (newId == null) return;

		if (decoded.kind === 'slot') {
			const copy: Slot = {
				...(source as Slot),
				id: newId,
				weekday: placement.weekday,
				startTime: placement.startTime,
				durationMinutes: placement.durationMinutes,
				recurrence: serialiseRecurrence(copiedRule ?? WEEKLY)
			};
			// Every date the copy lands on, not just the first: a block that comes
			// round every two days appears several times in the window, and drawing
			// one of them would leave the rest missing until the next reload.
			for (const event of buildSlotEventsForDates(
				[copy],
				data.range.days.map((d: { date: string }) => d.date),
				data.categories,
				{ suppressed: suppressedKeys, moved: movedKeys }
			)) {
				calendar?.addEvent(event);
			}
			data.slots.push(copy);
		} else {
			const copy: Exceptional = {
				...(source as Exceptional),
				id: newId,
				date,
				startTime: placement.startTime,
				durationMinutes: placement.durationMinutes
			};
			const [event] = buildExceptionalEvents([copy], data.categories);
			calendar?.addEvent(event);
			data.exceptionals.push(copy);
		}
	}

	async function handleEventPersist(info: DragInfo) {
		const decoded = decodeEventId(info.event.id);
		if (!decoded) {
			info.revert();
			return;
		}
		const source =
			decoded.kind === 'slot' ? findSlot(decoded.refId) : findExceptional(decoded.refId);
		if (!source) {
			info.revert();
			return;
		}

		const placement = placementFromDates(info.event.start, info.event.end);
		const date = localDay(info.event.start);

		// Captured before the write, while `source` still says where it was.
		pushUndo({
			label: 'app.move',
			run: restorePlacement(decoded.kind, source, {
				weekday: decoded.kind === 'slot' ? (source as Slot).weekday : undefined,
				date: decoded.kind === 'slot' ? undefined : (source as Exceptional).date,
				startTime: source.startTime,
				durationMinutes: source.durationMinutes,
				recurrence: decoded.kind === 'slot' ? (source as Slot).recurrence : undefined
			})
		});

		const body = new FormData();
		body.set('id', String(source.id));
		body.set('startTime', placement.startTime);
		body.set('durationMinutes', String(placement.durationMinutes));
		setIdentityFields(body, source);

		// A block that repeats on something other than a weekday keeps its
		// rhythm somewhere the weekday cannot describe, so a drag has to move
		// that too — otherwise the block snaps back and the drag does nothing.
		let moved: Recurrence | null = null;
		if (decoded.kind === 'slot') {
			body.set('weekday', String(placement.weekday));
			const rule = parseRecurrence((source as Slot).recurrence);
			if (rule.kind !== 'weekly') {
				moved = reanchor(rule, info.event.start);
				setRecurrenceFields(body, moved);
			}
		} else body.set('date', date);

		// No `meta` fields go out with a move, so the server leaves the block's
		// options alone -- see metaPatchFromFormData.
		const result = await postGridAction(
			decoded.kind === 'slot' ? 'update' : 'updateExceptional',
			body,
			'Failed to move block.'
		);
		if (!result) {
			info.revert();
			return;
		}

		source.startTime = placement.startTime;
		source.durationMinutes = placement.durationMinutes;
		if (decoded.kind === 'slot') {
			(source as Slot).weekday = placement.weekday;
			if (moved) (source as Slot).recurrence = serialiseRecurrence(moved);
		} else (source as Exceptional).date = date;
	}

	/*
	 * This screen's one verb, drawn by the room's bar — see $lib/room-action.
	 *
	 * One button, not two. "+ One-off" and "+ Weekly" made you answer "how
	 * often does this repeat" before you had said what it was — and the form
	 * asks the same question again, two lines below the name. So it opens the
	 * form on the day you are looking at, and both keyboard shortcuts still
	 * open it at their own setting.
	 */
	setRoomAction(() => ({
		label: t('tasks.plan.newBlock'),
		open: showForm,
		run: () => (showForm ? closeForm() : startNew('weekly'))
	}));
</script>

<svelte:window onkeydown={handleKeydown} />

<!--
	Tighter on a phone.

	Six things stack above the grid — tabs, toolbar, schemes, the day strip, the
	todo strip — and a 16px gap between each of them spent nearly a hundred
	pixels of a 900px screen on air, before any of the plan was visible. The
	laptop keeps the roomier rhythm; it has the room.
-->
<div class="space-y-2 sm:space-y-4">
	{#if showWelcome}
		<!-- Shown once, on the way in from first run: the grid's two gestures are
		     not discoverable by looking at it. -->
		<div
			class="rise flex items-start justify-between gap-4 border border-gray-200 bg-white p-4 shadow-card"
		>
			<div>
				<h2 class="text-sm font-semibold text-gray-900">{t('tasks.plan.thisIsYourWeek')}</h2>
				<ul class="mt-2 space-y-1 text-sm text-gray-600">
					<li>{t('tasks.plan.dragAcrossAnEmptyStretch')}</li>
					<li>
						{t('tasks.plan.press')}
						<Kbd keys="?" />
						{t('tasks.plan.forEverythingTheKeyboardCan')}
					</li>
				</ul>
			</div>
			<button type="button" class="btn btn-sm" onclick={() => (showWelcome = false)}
				>{t('tasks.plan.gotIt')}</button
			>
		</div>
	{/if}

	<!--
		The plan is one surface, the shape every room has: its controls as a
		block along the top, a rule under them, the grid edge to edge below.

		The controls are two rows at most. Where you are and how much of it is
		on screen on the first — ← date →, where the week begins, and on the
		right the saved weeks and Day / Week / Month. What is waiting for a time
		on the second, narrowed the way the task list narrows.
	-->
	<!--
		The plan on the whole screen: the browser's own full screen, of this
		surface — the controls and the grid, nothing of the shell. Dialogs it
		opens still come up over it.
	-->
	<div bind:this={planSurface} class="plan-surface">
		<RoomSurface>
			{#snippet tools()}
				<!--
				Where you are and how much of it is on screen, on one line at every
				width that has one: ← the date → on the left, then Day / Week / Month
				with where the week begins, the saved weeks and Full screen on the right.
				The week's start is drawn in every view and only visible in the
				week, so changing view never moves what is beside it.
			-->
				<div class="flex w-full flex-wrap items-center gap-x-3 gap-y-2" data-tour="plan-toolbar">
					<PeriodNav
						unit={{
							day: t('tasks.plan.day'),
							week: t('tasks.plan.week'),
							month: t('tasks.plan.month')
						}[effectiveView]}
						atNow={data.range.isCurrent}
						prevDisabled={!data.range.prev}
						onprev={goToPrevWeek}
						onnext={goToNextWeek}
						onnow={goToToday}
						onwarm={warm}
					>
						<span class="block truncate text-sm text-gray-700">
							{#if effectiveView === 'month'}
								{monthLabel(data.range.month)}
							{:else if effectiveView === 'day'}
								<!-- One day is one date. "Sep 1 — Sep 1" is a range with nothing
							     in it, and it read as a bug every time. -->
								{formatWeekDate(data.range.from)}
							{:else}
								{rangeOf(data.range.from, data.range.last, now())}
							{/if}
						</span>
					</PeriodNav>

					<div
						class="plan-view-controls controls-sm flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full sm:flex-[1_0_auto]"
					>
						<!-- The phone's order at every width: the view first, Full screen
						     last, the saved weeks and the list just before it. On a phone
						     the week's start is left to Preferences and the saved weeks and
						     the list fold behind More, so it all shares the one line under
						     the date rather than taking two or three. -->
						<!-- On a phone the row is the controls': the view takes what the
						     two squares beside it leave, rather than sitting at its
						     own width with the row's slack in the gaps. -->
						<div
							use:sliding
							class="seg max-sm:flex-1 max-sm:[&>button]:flex-1"
							role="group"
							aria-label={t('tasks.plan.howMuchToShow')}
						>
							{#each [['day', t('tasks.plan.day')], ['week', t('tasks.plan.week')], ['month', t('tasks.plan.month')]] as [mode, label] (mode)}
								<button
									onclick={() => setView(mode as PlanView)}
									aria-pressed={(pendingView ?? effectiveView) === mode}
									title={t('tasks.plan.viewGCycles', { label: label })}>{label}</button
								>
							{/each}
						</div>
						<div
							class="shrink-0 max-sm:hidden {effectiveView === 'week' ? '' : 'invisible'}"
							inert={effectiveView !== 'week'}
							data-tour="plan-week-start"
						>
							<Picker
								value={String(weekStartWeekday)}
								options={weekStartOptions}
								onpick={(next) => startWeekOn(Number(next))}
								label={t('tasks.plan.weekStartsOn')}
							/>
						</div>
						<!-- The rest of the controls fold under here on a phone, and the
						     chevron says which way: down to open them, up to fold. -->
						<button
							type="button"
							class="btn btn-sm plan-square sm:hidden"
							aria-expanded={mobileControlsOpen}
							aria-label={t('ui.more')}
							title={t('ui.more')}
							onclick={() => (mobileControlsOpen = !mobileControlsOpen)}
						>
							<Icon
								name="chevron-down"
								size={18}
								class="transition-transform {mobileControlsOpen ? 'rotate-180' : ''}"
							/>
						</button>

						<!-- On a narrow phone these open on their own row, so Full screen
						     stays at the end of the first row at both states. -->
						<div
							class="ml-auto flex shrink-0 items-center gap-2 max-[420px]:order-2 max-[420px]:w-full max-[420px]:justify-end {mobileControlsOpen
								? ''
								: 'max-[420px]:hidden max-sm:invisible'}"
							inert={narrowScreen && !mobileControlsOpen}
						>
							<!-- A saved shape of a week, loaded over this one: it opens a dialog,
					     so it is a button beside the view, not a fourth position in it. -->
							<button
								type="button"
								onclick={() => (schemesExpanded = true)}
								aria-haspopup="dialog"
								class="btn btn-sm shrink-0"
								title={t('tasks.plan.savedShapesOfAWeek')}
								aria-label={t('tasks.plan.schemes')}
								data-tour="plan-schemes"
							>
								<Icon name="scheme" size={14} />
								<span class="hidden sm:inline">{t('tasks.plan.schemes')}</span>
							</button>

							<!-- The same views as a list of their days; the calendar is the default. -->
							<button
								type="button"
								onclick={toggleList}
								aria-pressed={data.asList}
								class="btn btn-sm shrink-0"
								title={data.asList ? t('tasks.plan.showAsCalendar') : t('tasks.plan.showAsList')}
								aria-label={data.asList
									? t('tasks.plan.showAsCalendar')
									: t('tasks.plan.showAsList')}
								data-tour="plan-as-list"
							>
								<Icon name={data.asList ? 'calendar' : 'list'} size={14} />
							</button>
						</div>

						<!-- Full screen stays in the same place while More opens beside it. -->
						{#if canFullscreen}
							<button
								type="button"
								onclick={toggleFullscreen}
								aria-pressed={fullscreen}
								class="btn btn-sm plan-square shrink-0 max-[420px]:order-1"
								title={fullscreen ? t('tasks.plan.leaveFullScreen') : t('tasks.plan.fullScreen')}
								aria-label={fullscreen
									? t('tasks.plan.leaveFullScreen')
									: t('tasks.plan.fullScreen')}
							>
								<Icon name="maximize" size={14} />
							</button>
						{/if}
					</div>
				</div>
			{/snippet}

			{#snippet filters()}
				{#if data.todos.length > 0 && (!narrowScreen || mobileControlsOpen)}
					<!--
					What is waiting for a time, narrowed the way the task list narrows
					it, with the switch that shows it as the strip's one verb. It
					starts shut: a staging area, not the plan, so the grid keeps the
					top of the page. Dropping a block anywhere on this row or the
					strip under it takes the block off the day.
				-->
					<div class="w-full" data-tour="plan-tray">
						<FilterBar
							name="plan-tray"
							on={trayNarrowed}
							summary={trayNarrowed ? t('tasks.plan.trayNarrowed') : ''}
							onclear={clearTray}
							verb={trayToggle}
							trailing={traySort}
						>
							{#snippet lead()}
								<SearchField
									bind:value={trayLooking}
									oninput={() => (todosOpen = true)}
									label={t('todoRows.searchTheseTasks')}
								/>
							{/snippet}
							{#snippet count()}
								<ShowingCount
									total={data.todos.length}
									shown={trayMatches.length}
									said={(count) => t('todoRows.showingCount', { count })}
								/>
							{/snippet}
							<Picker
								value={trayNotebook}
								options={trayNotebooks}
								onpick={(next) => {
									trayNotebook = next;
									todosOpen = true;
								}}
								label={t('ui.notebook')}
								class="min-w-36 flex-1 sm:flex-none"
							/>
							{#if trayTagNames.length > 0 || isTagFiltering(trayTags)}
								<TagFilterControl
									tags={trayTagNames}
									value={trayTags}
									onchange={(next) => {
										trayTags = next;
										todosOpen = true;
									}}
									name="plan-tray-tags"
									class="min-w-36 flex-1 sm:flex-none"
								/>
							{/if}
						</FilterBar>
					</div>
				{/if}
			{/snippet}

			{#if data.todos.length > 0 && todosOpen}
				<section id="plan-tray-pills" class="border-b border-gray-200 p-3">
					<!-- Cards in even columns, each its own height; the first few rows
				     and the rest behind "Show all", so the page scrolls rather than
				     a box inside it. -->
					<div class="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start gap-2">
						{#each trayAll ? trayMatches : trayMatches.slice(0, TRAY_SHOWN) as todo (todo.id)}
							<!-- The todo card the board's rail draws — see `TodoCard`. Pressing
						     it picks it up for a tap on the grid; dragging drops it there. -->
							<TodoCard
								onclick={() => (placingTodoId = placingTodoId === todo.id ? null : todo.id)}
								onkeydown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										placingTodoId = placingTodoId === todo.id ? null : todo.id;
									}
								}}
								role="button"
								tabindex={0}
								aria-pressed={placingTodoId === todo.id}
								class="lift cursor-pointer text-left {placingTodoId === todo.id
									? 'outline-2 outline-offset-2 outline-gray-900'
									: ''}"
								title={todo.title}
								hint={t('tasks.plan.tapItThenTapATime')}
								color={todo.categoryColor}
								doing={todo.status === 'doing'}
							>
								{#snippet meta()}
									<!-- What it is filed under and when it is owed, in words: which
								     of these is for today is the reason to open the strip. -->
									{#if todo.due === 'today'}
										<span class="font-medium">{t('tasks.plan.today2')}</span>
									{:else if todo.due === 'overdue'}
										<span class="font-medium">{t('tasks.plan.owed')}</span>
									{/if}
									<RatingBadges values={todo.ratings} />
									{#if todo.notebookTitle}
										<span class="inline-flex items-center gap-1">
											<Icon name="notebook" size={12} />{todo.notebookTitle}
										</span>
									{/if}
									{#each todo.tags as tag (tag.id)}<span>{tag.name}</span>{/each}
								{/snippet}
							</TodoCard>
						{:else}
							<div class="col-span-full">
								<EmptyState
									compact
									filtered
									onclear={() => {
										trayLooking = '';
										clearTray();
									}}
								/>
							</div>
						{/each}
					</div>
					<div class="mt-2 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1">
						{#if placingTodo}
							<span class="text-xs text-gray-600"
								>{t('tasks.plan.nowTapATimeFor', { title: placingTodo.title })}</span
							>
							<button
								type="button"
								class="btn btn-sm btn-quiet"
								onclick={() => (placingTodoId = null)}>{t('tasks.plan.cancel')}</button
							>
						{:else}
							<span class="text-xs text-gray-500">{t('tasks.plan.tapOneThenTapA')}</span>
						{/if}
						{#if trayMatches.length > TRAY_SHOWN}
							<button
								type="button"
								class="btn btn-sm ml-auto"
								aria-expanded={trayAll}
								onclick={() => (trayAll = !trayAll)}
							>
								{trayAll
									? t('tasks.plan.trayFewer')
									: t('tasks.plan.trayAll', { count: trayMatches.length })}
							</button>
						{/if}
					</div>
				</section>
			{/if}

			{#if agenda}
				<!--
				The week on a phone: each day a heading, its blocks under it in time
				order. The heading opens that day's time grid, which is where a block
				is drawn out or a todo is given an hour; + makes a block on the day.
			-->
				<div class="plan-agenda" data-tour="plan-grid">
					{#each agendaDays as day, dayIndex (day.date)}
						<section aria-label={day.label}>
							<div class="plan-agenda-day controls-sm">
								<button
									type="button"
									class="plan-agenda-open min-w-0 flex-1 text-left"
									onclick={() => openDay(day.date)}
									title={placingTodo
										? t('tasks.plan.nowTapATimeFor', { title: placingTodo.title })
										: t('tasks.plan.openTheDay')}
								>
									<span class="text-sm font-semibold text-gray-900">{day.label}</span>
									{#if day.isToday}<span class="text-xs text-gray-600">{t('app.today')}</span>{/if}
									<Icon name="chevron-right" size={14} />
								</button>
								<button
									type="button"
									class="icon-btn"
									title={t('tasks.plan.newBlockOn', { day: day.label })}
									aria-label={t('tasks.plan.newBlockOn', { day: day.label })}
									onclick={() => {
										selectOffsetForDate(day.date);
										startNew('weekly', day.date);
									}}
								>
									<Icon name="plus" />
								</button>
							</div>
							{#if day.events.length === 0}
								<p class="plan-agenda-none text-xs text-gray-500">
									{t('tasks.plan.nothingPlanned')}
								</p>
							{:else}
								<ul class="divide-y divide-gray-200">
									{#each day.events as item, i (item.id)}
										{@const flat = agendaFlatIndex(dayIndex, i)}
										<li
											class="list-row plan-agenda-row {item.inactive ? 'opacity-60' : ''}"
											data-row
											use:listCursor={agendaCursor === flat}
										>
											<span class="row-rail">
												{#if item.mark}
													<button
														type="button"
														class="-m-1 flex shrink-0 p-1"
														aria-pressed={item.mark === 'done'}
														title={item.mark === 'done'
															? t('tasks.plan.putBlockBackToPending', { title: item.title })
															: t('tasks.plan.markBlockAsDone', { title: item.title })}
														aria-label={item.mark === 'done'
															? t('tasks.plan.putBlockBackToPending', { title: item.title })
															: t('tasks.plan.markBlockAsDone', { title: item.title })}
														onclick={() => toggleMark(item.kind, item.refId, day.date)}
													>
														<TickBox done={item.mark === 'done'} />
													</button>
												{/if}
											</span>
											<button
												type="button"
												class="list-row-main plan-agenda-body text-left"
												onclick={() => openAgendaItem(item)}
												disabled={!item.opens}
											>
												<span class="tabular block text-xs text-gray-600">{item.when}</span>
												<span
													class="block truncate text-sm font-medium text-gray-900 {item.inactive
														? 'line-through'
														: ''}">{item.title}</span
												>
												{#if item.category || item.notebook}
													<span
														class="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs text-gray-600"
													>
														{#if item.category}
															<CategoryMark name={item.category} color={item.color} />
														{/if}
														{#if item.notebook}
															<span class="inline-flex min-w-0 items-center gap-1">
																<Icon name="notebook" size={12} /><span class="truncate"
																	>{item.notebook}</span
																>
															</span>
														{/if}
													</span>
												{/if}
											</button>
										</li>
									{/each}
								</ul>
							{/if}
						</section>
					{/each}
				</div>
			{:else}
				<!--
			A month gets more height than the window, on purpose.

			Six rows inside 70vh is about a hundred pixels each, which fits three
			events and then says "+2 more" for the rest of what the day holds — the
			grid ends up describing itself instead of the month. It is taller than the
			viewport and the page scrolls, which is the trade every calendar makes.
		-->
				<div
					bind:this={gridWrap}
					data-tour="plan-grid"
					class="plan-grid relative {effectiveView === 'month'
						? 'plan-month'
						: ''} {effectiveView === 'month'
						? 'h-[calc(100dvh-12rem)] min-h-[54rem]'
						: gridDays === 1
							? 'h-[62vh]'
							: 'h-[70vh]'}"
					style={fillPx === null ? undefined : `height: ${fillPx}px`}
					use:gridZoomWheel
					use:selectionSurface
					onpointerdowncapture={onGridPointerDown}
					onpointerupcapture={onGridPointerUp}
					onpointermovecapture={onGridPointerMove}
					onpointercancelcapture={() => cancelHold()}
					role="application"
				>
					{#if marqueeRect}
						<!-- Drawn over the grid rather than inside it, so it can span
					     columns without the calendar reflowing anything. -->
						<div
							class="pointer-events-none absolute z-30 border-2 border-gray-900 bg-gray-900/10"
							style="left:{marqueeRect.left}px; top:{marqueeRect.top}px; width:{marqueeRect.width}px; height:{marqueeRect.height}px"
						></div>
					{/if}

					{#if selectedEventIds.size > 1}
						<div
							class="pointer-events-none absolute bottom-2 left-2 z-30 border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 shadow-card"
						>
							{t('tasks.plan.selectedDragOne', { size: selectedEventIds.size })}
						</div>
					{/if}

					{#if browser && widthChecked}
						<Calendar
							bind:this={ec}
							plugins={[TimeGrid, DayGrid, Interaction]}
							options={gridOptions}
						/>
					{/if}

					<!--
				The wash that says the next week is on its way.

				Over the grid and nothing else, because the grid is the only part
				about to change — and `pointer-events: none` so it is a statement
				rather than a shutter: a press that lands during it still lands.
			-->
					{#if waiting}
						<div class="grid-waiting" aria-hidden="true"></div>
					{/if}
				</div>
				<div
					class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-gray-200 px-4 py-2"
				>
					<!--
				All of this is mouse-and-keyboard advice — drag, Ctrl, scroll — so a
				touch screen has no use for it, and `kbd-hint` is what hides a thing on a
				coarse pointer. It was squeezing the zoom control beside it into a
				one-letter-per-line ribbon on a phone, to say something the phone cannot
				do.
			-->
					<!-- The touch equivalent, said where a touch screen will see it — the
			     line below is hidden on a coarse pointer, and used to be the only
			     place the grid explained how to make a block. -->
					<p class="hidden text-xs text-gray-500 [@media(pointer:coarse)]:block">
						{t('tasks.plan.pressAndHoldOnThe')}
					</p>
					<p class="kbd-hint min-w-0 flex-1 text-xs text-gray-500">
						{t('tasks.plan.dragToCreateDrag')}
						<Kbd keys={t('tasks.plan.ctrl')} />
						{t('tasks.plan.whileDraggingToDuplicateOr')}
						<Kbd keys={t('tasks.plan.alt')} />
						{t('tasks.plan.toMoveOrResizeJust')}
						<Kbd keys={t('tasks.plan.shift')} />
						{t('tasks.plan.dragToSelectSeveralThen')}
						<Kbd keys={t('tasks.plan.ctrl')} />+<Kbd keys="Z" />
						{t('tasks.plan.undoesSnapsTo15min')}
					</p>
					<div class="flex shrink-0 items-center gap-1">
						<span class="mr-1 text-xs whitespace-nowrap text-gray-500">
							{t('tasks.plan.zoom')}
							<span class="kbd-hint"
								>(<Kbd keys={t('tasks.plan.ctrl')} />{t('tasks.plan.scroll')}</span
							>
						</span>
						<!--
					The design pass replaced white-with-a-border-and-a-shadow everywhere
					except here, so this one control was still wearing the old clothes.
					A stepper is two quiet square buttons around the value they change,
					and the value is the reset.
				-->
						<button
							type="button"
							onclick={() => setZoom(zoomIndex - 1)}
							disabled={zoomIndex === 0}
							title={t('tasks.plan.zoomOut2')}
							aria-label={t('tasks.plan.zoomOut')}
							class="icon-btn disabled:cursor-not-allowed disabled:opacity-30">&minus;</button
						>
						<!-- As wide as the widest it can say, so pressing + or − does not
						     move the + along with the number. See `.count-slot`. -->
						<button
							type="button"
							onclick={() => setZoom(GRID_DEFAULT_ZOOM_INDEX)}
							title={t('tasks.plan.resetZoom0')}
							class="btn btn-sm tabular count-slot justify-items-center"
						>
							<span class="count-widest" aria-hidden="true">{zoomPercent(widestZoom)}%</span>
							<span>{zoomPercent(slotHeight)}%</span>
						</button>
						<button
							type="button"
							onclick={() => setZoom(zoomIndex + 1)}
							disabled={zoomIndex === GRID_ZOOM_LEVELS.length - 1}
							title={t('tasks.plan.zoomIn2')}
							aria-label={t('tasks.plan.zoomIn')}
							class="icon-btn disabled:cursor-not-allowed disabled:opacity-30">+</button
						>
					</div>
				</div>
			{/if}
		</RoomSurface>
	</div>

	<!--
		Saved weeks, calendars from elsewhere, the starter weeks and a CSV: the
		things that lay a whole plan down at once, in one dialog. It opens over
		the grid rather than pushing it down, and most people open it once a
		month.
	-->
	<Modal
		bind:open={schemesExpanded}
		title={t('tasks.plan.schemes')}
		size="lg"
		onclose={() => {
			confirmingLoadSchemeId = null;
			confirmingDeleteSchemeId = null;
			confirmingTemplate = null;
		}}
	>
		<div class="space-y-4" id="plan-schemes-panel">
			<form
				method="post"
				action="?/saveScheme"
				use:enhance={() => {
					return async ({ result, update }) => {
						await update();
						if (result.type === 'success') {
							newSchemeName = '';
						}
					};
				}}
				class="space-y-2"
			>
				<div class="text-sm font-medium text-gray-900">
					{t('tasks.plan.saveCurrentPlanAsScheme')}
				</div>
				<!-- What a scheme is, once, where it is made. Saying it here is
				     what makes the Load button's warning short enough to read. -->
				<p class="text-xs text-gray-500">
					{t('tasks.plan.aSchemeIsYourRepeating')}
				</p>
				<div class="flex gap-2">
					<OneLine
						name="label"
						placeholder={t('tasks.plan.schemeName')}
						bind:value={newSchemeName}
						class="input min-w-0 flex-1"
						required
						autofocus
					/>
					<button type="submit" class="btn btn-primary"> {t('ui.save')} </button>
				</div>
			</form>

			<Card flush>
				<div class="eyebrow border-b border-gray-200 px-4 py-2.5 text-gray-500">
					{t('tasks.plan.savedSchemes')}
				</div>
				{#if data.schemes.length === 0}
					<div class="px-3">
						<EmptyState icon="calendar" title={t('tasks.plan.noSchemesSavedYet')} compact />
					</div>
				{:else}
					<div class="divide-y divide-gray-200">
						{#each data.schemes as scheme (scheme.id)}
							<!--
								Two rows on a phone, one on a desktop.

								It was a single flex row — name, Rename, Load, Delete — and on
								a narrow screen the name was the only thing that could give,
								so it collapsed to a sliver and the schemes were a list of
								identical unlabelled rows. The name is what somebody is
								choosing between, so it gets its own line where there is not
								room for both.
							-->
							<div class="space-y-2 px-4 py-3 sm:flex sm:items-center sm:gap-4 sm:space-y-0">
								<form method="post" action="?/renameScheme" use:enhance class="min-w-0 sm:flex-1">
									<input type="hidden" name="schemeId" value={scheme.id} />
									<div class="flex gap-2">
										<OneLine
											name="label"
											value={scheme.name}
											class="input w-full min-w-0"
											required
											ariaLabel="Name of this scheme"
										/>
										<button
											type="submit"
											class="icon-btn shrink-0"
											title={t('ui.rename')}
											aria-label={t('ui.rename')}
										>
											<Icon name="check" />
										</button>
									</div>
								</form>

								{#if confirmingLoadSchemeId === scheme.id}
									<!--
										The warning as a sentence, and the button as a button.

										It used to BE the button — a paragraph of text in a control,
										which on a phone was a long dark slab lying across the row
										and half of the one under it. The words still have to be
										read before it is pressed; they just are not a target.
									-->
									<div class="min-w-0 sm:shrink-0">
										<p class="mb-1.5 text-xs text-gray-500">
											{t('tasks.plan.replacesYourRepeatingWeekOneOff')}
										</p>
										<div class="flex gap-2">
											<form
												method="post"
												action="?/loadScheme"
												use:enhance={() => {
													return async ({ update }) => {
														await update({ reset: false });
														confirmingLoadSchemeId = null;
													};
												}}
											>
												<input type="hidden" name="schemeId" value={scheme.id} />
												<button type="submit" class="btn btn-primary">
													{t('tasks.plan.loadIt')}
												</button>
											</form>
											<button
												type="button"
												onclick={() => (confirmingLoadSchemeId = null)}
												class="btn"
											>
												{t('ui.cancel')}
											</button>
										</div>
									</div>
								{:else if confirmingDeleteSchemeId === scheme.id}
									<div class="flex shrink-0 items-center gap-2">
										<form
											method="post"
											action="?/deleteScheme"
											use:enhance={() => {
												return async ({ update }) => {
													await update({ reset: false });
													confirmingDeleteSchemeId = null;
												};
											}}
										>
											<input type="hidden" name="schemeId" value={scheme.id} />
											<button type="submit" class="btn btn-danger" use:armed>
												{t('tasks.plan.deleteIt')}
											</button>
										</form>
										<button
											type="button"
											onclick={() => (confirmingDeleteSchemeId = null)}
											class="btn"
										>
											{t('ui.cancel')}
										</button>
									</div>
								{:else}
									<div class="flex shrink-0 items-center gap-2">
										<button
											type="button"
											onclick={() => {
												confirmingLoadSchemeId = scheme.id;
												confirmingDeleteSchemeId = null;
											}}
											class="btn"
										>
											{t('tasks.plan.load')}
										</button>
										<button
											title={t('ui.delete')}
											aria-label={t('tasks.plan.delete', { name: scheme.name })}
											type="button"
											onclick={() => {
												confirmingDeleteSchemeId = scheme.id;
												confirmingLoadSchemeId = null;
											}}
											class="icon-btn icon-btn-danger"
										>
											<Icon name="trash" />
										</button>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</Card>

			<!--
				Calendars somebody else controls.

				Read-only and one-way on purpose: an `.ics` address needs no OAuth
				and stores no token that could be stolen, and it is the one thing
				Google, Outlook, Fastmail and Nextcloud all agree on. In Google
				Calendar it is Settings → your calendar → "Secret address in iCal
				format".
			-->
			<!--
				Folded to begin with.

				Subscribing to a calendar is a thing somebody does once, and the
				panel is a paragraph of instructions and three fields — which sat
				under the schemes, open, every time the drawer was opened for the
				schemes. It is not the reason anybody comes here.
			-->
			<Card flush>
				<button
					type="button"
					onclick={() => (calendarsOpen = !calendarsOpen)}
					class="eyebrow flex w-full items-center gap-1.5 border-b border-gray-200 px-4 py-2.5 text-left text-gray-500 hover:text-gray-900"
					aria-expanded={calendarsOpen}
				>
					<Icon name={calendarsOpen ? 'chevron-down' : 'chevron-right'} size={14} />
					{t('tasks.plan.calendarsYouSubscribeTo')}
					{#if data.feeds.length > 0}
						<span class="text-gray-500">({data.feeds.length})</span>
					{/if}
				</button>
				{#if calendarsOpen}
					{#if data.feeds.length === 0}
						<div class="px-3">
							<EmptyState
								icon="calendar"
								title={t('tasks.plan.noCalendarsSubscribedYet')}
								compact
							/>
						</div>
					{:else}
						<ul class="divide-y divide-gray-200">
							{#each data.feeds as feed (feed.id)}
								<li class="flex flex-wrap items-center gap-3 px-4 py-3">
									<Swatch color={feed.color} />
									<div class="min-w-0 flex-1">
										<p class="truncate text-sm text-gray-900">{feed.name}</p>
										{#if feed.lastError}
											<p class="truncate text-xs text-amber-700">
												{t('tasks.plan.lastFetchFailed', { lastError: feed.lastError })}
											</p>
										{:else if feed.fetchedAt}
											<p class="text-xs text-gray-500">
												{t('tasks.plan.read', {
													t: momentOf(feed.fetchedAt, now())
												})}
											</p>
										{/if}
									</div>
									<form method="post" action="?/removeCalendar" use:enhance class="shrink-0">
										<input type="hidden" name="id" value={feed.id} />
										<button
											class="icon-btn icon-btn-danger"
											title={t('tasks.plan.stopSubscribing')}
											aria-label={t('tasks.plan.stopSubscribingTo', { name: feed.name })}
											use:armed
										>
											<Icon name="trash" size={14} />
										</button>
									</form>
								</li>
							{/each}
						</ul>
					{/if}

					<form
						method="post"
						action="?/addCalendar"
						use:enhance
						class="border-t border-gray-200 p-4"
					>
						<!--
						The address gets a line of its own on a phone.

						Four controls on one row left it about two characters wide —
						long enough to show "ht" of an iCal URL, which is the one field
						here nobody can type from memory and everybody pastes.
					-->
						<div class="flex flex-wrap gap-2">
							<input
								autocomplete="off"
								name="url"
								type="url"
								placeholder={t('tasks.plan.httpsCalendarGoogleComCalendarIcalBasicI')}
								required
								class="input w-full min-w-0 sm:order-2 sm:w-auto sm:flex-1"
								aria-label={t('tasks.plan.theCalendarSIcalAddress')}
							/>
							<OneLine
								name="label"
								placeholder={t('tasks.plan.work')}
								class="input w-32 sm:order-1"
								required
								ariaLabel="What to call it"
							/>
							<ColorWell name="color" value="#6b7280" class="sm:order-3" label={t('ui.colour')} />
							<button
								class="btn btn-primary sm:order-4"
								title={t('tasks.plan.subscribe')}
								aria-label={t('tasks.plan.subscribe')}
							>
								<Icon name="plus" />
							</button>
						</div>
						<p class="mt-2 text-xs text-gray-500">
							{t('tasks.plan.inGoogleCalendarSettings')}
						</p>
					</form>
				{/if}
			</Card>

			<!--
				The starter weeks, still available.

				These were offered once during onboarding and then never again, so
				anybody who skipped that step — or whose life changed in March — had
				no way back to them. Same three weeks, same application, behind the
				same confirmation as loading a scheme, because it replaces the plan.
			-->
			<Card flush>
				<div class="eyebrow border-b border-gray-200 px-4 py-2.5 text-gray-500">
					{t('tasks.plan.startFromATemplate')}
				</div>
				<div class="divide-y divide-gray-200">
					{#each data.templates as template (template.key)}
						<div class="flex items-center gap-4 px-4 py-3">
							<div class="min-w-0 flex-1">
								<p class="text-sm font-medium text-gray-900">{t(template.label)}</p>
								<p class="text-xs text-gray-500">{t(template.description)}</p>
							</div>
							<form
								method="post"
								action="?/applyTemplate"
								use:enhance={() => {
									return async ({ update }) => {
										await update({ reset: false });
										confirmingTemplate = null;
									};
								}}
								class="shrink-0"
							>
								<input type="hidden" name="key" value={template.key} />
								{#if confirmingTemplate === template.key}
									<button type="submit" class="btn btn-danger" use:armed>
										{t('tasks.plan.thisReplacesYourPlanContinue')}
									</button>
								{:else}
									<button
										type="button"
										onclick={() => {
											confirmingTemplate = template.key;
											confirmingLoadSchemeId = null;
											confirmingDeleteSchemeId = null;
										}}
										class="btn"
									>
										{t('tasks.plan.use')}
									</button>
								{/if}
							</form>
						</div>
					{/each}
				</div>
			</Card>
			<Card flush>
				<button
					type="button"
					onclick={() => (showCsvImport = !showCsvImport)}
					class="eyebrow flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-gray-500 hover:text-gray-900"
					aria-expanded={showCsvImport}
				>
					<Icon name={showCsvImport ? 'chevron-down' : 'chevron-right'} size={14} />
					{t('tasks.plan.importCsv')}
				</button>
				{#if showCsvImport}
					<form
						method="post"
						action="?/importCsv"
						use:enhance={() => {
							return async ({ update }) => {
								await update();
							};
						}}
						class="space-y-3 border-t border-gray-200 px-4 py-4"
					>
						<p class="text-xs text-gray-500">
							{t('tasks.plan.formatHTimeDDuration')}
						</p>
						<textarea
							name="csv"
							rows="8"
							placeholder={t('tasks.plan.hDMTWTFSSn61030WakeUpWakeUpWakeUpWakeUpW')}
							class="textarea block w-full font-mono text-xs"
						></textarea>
						<div class="flex items-center gap-4">
							<label class="flex items-center gap-2 text-sm text-gray-700">
								<input type="checkbox" name="clearExisting" class="border-gray-300" />
								{t('tasks.plan.clearExistingPlan')}
							</label>
						</div>
						<button type="submit" class="btn btn-primary btn-sm">
							{t('tasks.plan.import')}
						</button>
					</form>
				{/if}
			</Card>
		</div>
	</Modal>

	<Modal
		bind:open={showDropChoice}
		title={t('tasks.plan.placeBlock')}
		size="sm"
		onclose={cancelDrop}
	>
		<p class="text-sm text-gray-700">{t('tasks.plan.moveOrCopyBlock')}</p>
		{#snippet footer()}
			<button type="button" class="btn" onclick={cancelDrop}>{t('ui.cancel')}</button>
			<button type="button" class="btn" onclick={() => chooseDrop(true)}>{t('ui.copy')}</button>
			<button type="button" class="btn btn-primary" onclick={() => chooseDrop(false)}
				>{t('tasks.plan.moveHere')}</button
			>
		{/snippet}
	</Modal>

	<Modal bind:open={showCopyPanel} title={t('tasks.plan.copyToDays')} size="sm">
		<form
			method="post"
			action="?/copyToWeekdays"
			use:enhance={() => {
				return async ({ update }) => {
					await update({ reset: false });
					showCopyPanel = false;
					multiselect = false;
					selectedIds = new Set();
				};
			}}
		>
			<input type="hidden" name="ids" value={[...selectedIds].join(',')} />
			<input type="hidden" name="targetDays" value={[...copyTargetDays].join(',')} />
			<div class="mb-3 flex flex-wrap gap-2">
				{#each weekdayNames as day, i (i)}
					<label
						class="flex items-center gap-1.5 px-2 py-1 text-sm {selectedWeekday === i
							? 'cursor-not-allowed text-gray-500'
							: 'cursor-pointer text-gray-700 hover:bg-gray-50'}"
					>
						<input
							type="checkbox"
							checked={copyTargetDays.has(i)}
							disabled={selectedWeekday === i}
							onchange={() => {
								if (copyTargetDays.has(i)) {
									copyTargetDays = new Set([...copyTargetDays].filter((x) => x !== i));
								} else {
									copyTargetDays = new Set([...copyTargetDays, i]);
								}
							}}
							class="sr-only"
						/>
						<span
							class="inline-block h-4 w-4 border {copyTargetDays.has(i)
								? 'on-fill'
								: 'border-gray-400 bg-white'}"
						></span>
						{day}
					</label>
				{/each}
			</div>
			<div class="flex gap-2">
				<button type="submit" class="btn btn-primary" disabled={copyTargetDays.size === 0}>
					{t('ui.copy')}
				</button>
				<button type="button" onclick={() => (showCopyPanel = false)} class="btn">
					{t('ui.cancel')}
				</button>
			</div>
		</form>
	</Modal>

	{#if multiselect && selectedIds.size > 0}
		<div
			class="fixed right-0 bottom-0 left-0 z-50 border-t border-gray-200 bg-white px-4 py-2 shadow-overlay"
		>
			<div class="mx-auto flex w-full max-w-page items-center justify-between gap-4">
				<span class="text-sm font-medium text-gray-900"
					>{t('tasks.plan.selected', { size: selectedIds.size })}</span
				>
				<div class="flex gap-2">
					<form
						id="bulk-delete-form"
						method="post"
						action="?/bulkDelete"
						use:enhance={() => {
							return async ({ update }) => {
								await update({ reset: false });
								confirmingBulkDelete = false;
								multiselect = false;
								selectedIds = new Set();
							};
						}}
					>
						<input type="hidden" name="ids" value={[...selectedIds].join(',')} />
						{#if confirmingBulkDelete}
							<button type="submit" class="btn btn-sm btn-danger" use:armed>
								{t('tasks.plan.confirmDelete')}
							</button>
						{:else}
							<button
								type="button"
								onclick={() => {
									confirmingBulkDelete = true;
								}}
								class="btn btn-sm btn-danger"
							>
								{t('tasks.plan.deleteSelected')}
							</button>
						{/if}
					</form>
					<button onclick={() => (showCopyPanel = true)} class="btn btn-sm">
						{t('tasks.plan.copyTo')}
					</button>
				</div>
			</div>
		</div>
	{/if}

	<Modal
		bind:open={showForm}
		phonePeek={editingKind === null}
		phoneAction={editingKind === null ? phoneAdd : undefined}
		phonePeekFocus={slotMode === 'activity' && activityChoice === NEW_ACTIVITY
			? '#activity-text'
			: undefined}
		error={form?.message}
		saved={editingKind === null ? t('tasks.plan.blockAdded') : undefined}
		onclose={() => {
			keepBlockDraft();
			closeForm();
		}}
		size="md"
		dock="side"
		title={editingBlockId !== null ? t('tasks.plan.editBlock') : t('tasks.plan.newBlock')}
		description={repeat === 'once'
			? t('tasks.plan.happensOnceOnOneDay')
			: t('tasks.plan.comesBackAsOften')}
	>
		{#snippet badge(inline: boolean)}
			<!--
				What the block is, and what it is filed under.

				The title can only say "Edit block"; this is the corner that says
				which block. Empty lines keep their space while hidden, so choosing
				something rewrites two lines and moves nothing. Beside the title on
				a phone it is the category alone: the name is in the field right
				under it, and the header has room for one thing.
			-->
			{#if !inline}
				<p
					data-block-heading
					class="truncate text-sm font-medium text-gray-900"
					class:invisible={!blockHeading.name}
				>
					{blockHeading.name || '\u00a0'}
				</p>
			{/if}
			{#if blockHeading.categoryName}
				<CategoryMark
					name={blockHeading.categoryName}
					color={blockHeading.ink}
					class={inline ? '' : 'mt-0.5'}
				/>
			{:else if !inline}
				<span class="pill invisible mt-0.5">{'\u00a0'}</span>
			{/if}
		{/snippet}
		<div bind:this={createFormEl} class="space-y-3">
			<!--
				`reset: false`, because this form is about to disappear.
				
				SvelteKit's `update()` resets the form element by default, and on a
				phone the round trip is long enough to see it happen: every field
				blanks, and then the dialog closes over the empty form it just made.
				Nothing wanted the reset — the form is destroyed on close, and on a
				failure it must keep what was typed rather than throw it away.
			-->
			<form
				id="block-form"
				method="post"
				action={formAction}
				use:enhance={() => {
					savingBlock = true;
					return async ({ result, update }) => {
						await update({ reset: false });
						savingBlock = false;
						if (result.type === 'success') {
							blockDraft = null;
							draftable = false;
							closeForm();
						}
					};
				}}
				class="space-y-3"
			>
				{#if editingBlockId !== null}
					<input type="hidden" name="id" value={editingBlockId} />
				{/if}

				<!--
					What the block is, first.

					On a phone the new block opened as a half sheet, and what showed in that
					half was how often it repeats and at what time — answers the tap on the
					grid had mostly given already — with the one thing nobody had said yet
					below the fold. The name goes on top, then the kind of thing it is.
				-->
				<FormGrid>
					{#if slotMode === 'category'}
						<Field label={t('ui.category')} span={12} required>
							<Picker
								name="categoryId"
								required
								value={String(formCategoryId ?? '')}
								options={data.categories.map((cat) => ({
									value: String(cat.id),
									label: cat.name
								}))}
								onpick={(next) => (formCategoryId = Number(next))}
								label={t('ui.category')}
							/>
						</Field>
					{:else if slotMode === 'task'}
						<Field label={t('tasks.plan.existingTask')} span={12} required>
							<Picker
								name="todoId"
								required
								search
								value={String(formTodoId ?? '')}
								options={data.todos.map((todo) => ({
									value: String(todo.id),
									label: todo.title
								}))}
								onpick={(next) => (formTodoId = Number(next))}
								label={t('tasks.plan.existingTask')}
							/>
						</Field>
					{:else if slotMode === 'workout'}
						<Field label={t('tasks.plan.workout')} span={12} required>
							<Picker
								name="workoutId"
								required
								value={String(formWorkoutId ?? '')}
								options={data.workouts.map((workout) => ({
									value: String(workout.id),
									label: workout.title
								}))}
								onpick={(next) => (formWorkoutId = Number(next))}
								label={t('tasks.plan.workout')}
							/>
						</Field>
					{:else}
						<Field label={t('tasks.plan.activity')} span={8} required>
							<!-- Typed at rather than scrolled: "lr" finds "learn guitar", and
							     a name no activity has is a new one — see `activityText`. -->
							<input type="hidden" name="activityId" value={activityChoice} />
							<input type="hidden" name="newActivityName" value={newActivityName} />
							<div class="relative">
								<PickOne
									name="activityText"
									id="activity-text"
									openOnFocus={false}
									free
									required
									bind:value={activityText}
									ariaLabel={t('tasks.plan.activity')}
									placeholder={t('tasks.plan.eGLearnGuitar')}
									options={data.activities.map((act: { id: number; name: string }) => ({
										value: act.name,
										label: act.name
									}))}
								/>
								<!-- Inside the field's far end, so it costs the form no line. -->
								{#if activityChoice === NEW_ACTIVITY && newActivityName}
									<span
										class="pill pointer-events-none absolute top-1/2 right-8 z-20 -translate-y-1/2"
										style="--pill: var(--section-accent)"
										data-testid="new-activity">{t('tasks.plan.newPill')}</span
									>
								{/if}
							</div>
						</Field>
						<!--
							Its category, asked only of a new one — drawn and hidden for an
							existing one, so typing past a match moves nothing on the form.
						-->
						<Field label={t('tasks.plan.itsCategory')} span={4} required>
							<div class:invisible={activityChoice !== NEW_ACTIVITY}>
								<select
									name="newActivityCategoryId"
									required={activityChoice === NEW_ACTIVITY}
									disabled={activityChoice !== NEW_ACTIVITY}
									class="select"
									bind:value={newActivityCategoryId}
									aria-label={t('tasks.plan.itsCategory')}
								>
									{#each data.categories as cat (cat.id)}
										<option value={cat.id}>{cat.name}</option>
									{/each}
								</select>
							</div>
						</Field>
					{/if}
				</FormGrid>

				<FormGrid>
					<Field label={t('tasks.plan.mode')} span={12} required>
						<!-- Only where there is a workout to pick: a mode that lands on an
						     empty list is a dead end. -->
						<Picker
							name="mode"
							required
							value={slotMode}
							options={[
								{ value: 'activity', label: t('tasks.plan.activity') },
								{ value: 'category', label: t('ui.category') },
								...(data.workouts.length > 0
									? [{ value: 'workout', label: t('tasks.plan.workout') }]
									: []),
								...(editingKind === null && data.todos.length > 0
									? [{ value: 'task', label: t('tasks.plan.existingTask') }]
									: [])
							]}
							onpick={(next) => {
								slotMode = next as typeof slotMode;
								if (slotMode === 'task') {
									repeat = 'once';
									formTodoId ??= data.todos[0]?.id ?? null;
								}
							}}
							label={t('tasks.plan.mode')}
						/>
					</Field>
				</FormGrid>

				<div class="flex items-center gap-3">
					<span class="shrink-0 text-sm font-medium text-gray-700">{t('tasks.plan.repeats')}</span>
					{#if editingKind}
						<span class="text-sm text-gray-500">
							{editingKind === 'slot' ? t('app.comesBack') : t('app.onceOnly')}
						</span>
						<!-- The two differ only in which day they name, so changing your
						     mind should not mean deleting one and retyping the other. -->
						<button
							type="button"
							onclick={convertRepeat}
							class="border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 shadow-sm hover:bg-gray-50"
							title={editingKind === 'slot'
								? t('tasks.plan.keepOnlyThisOccurrenceAnd')
								: t('tasks.plan.haveItComeBack')}
						>
							{editingKind === 'slot'
								? t('tasks.plan.makeItOnceOnly')
								: t('tasks.plan.makeItRecurrent')}
						</button>
					{:else}
						<div class="seg">
							{#each RECURRENCE_CHOICES as choice (choice.value)}
								<button
									type="button"
									onclick={() => {
										repeat = choice.value as 'weekly' | 'once';
										// A todo given a time happens once; repeating is a block's.
										if (repeat === 'weekly' && slotMode === 'task') slotMode = 'activity';
									}}
									aria-pressed={repeat === choice.value}
								>
									{t(choice.label)}
								</button>
							{/each}
						</div>
						{#if repeat === 'once'}
							<span class="text-xs text-gray-500">{t('tasks.plan.wonTComeBackNextWeek')}</span>
						{/if}
					{/if}
				</div>

				<!-- Recurrent but not weekly: the bins are fortnightly, rent is the
				     first of the month, a stretch routine is every third day. -->
				{#if repeat === 'weekly'}
					<div class="flex flex-wrap items-center gap-3 border border-gray-200 bg-gray-50 p-3">
						<span class="eyebrow shrink-0 text-gray-500">{t('tasks.plan.howOften')}</span>
						<input type="hidden" name="recurrenceKind" value={recurrenceKind} />

						<div class="seg seg-fill">
							{#each [{ v: 'weekly', l: t('tasks.plan.everyWeek') }, { v: 'weekdays', l: t('tasks.plan.someDays') }, { v: 'weeks', l: t('tasks.plan.everyNWeeks') }, { v: 'days', l: t('tasks.plan.everyNDays') }, { v: 'monthly', l: t('finance.ledgers.everyMonth') }] as opt (opt.v)}
								<button
									type="button"
									onclick={() => (recurrenceKind = opt.v as typeof recurrenceKind)}
									aria-pressed={recurrenceKind === opt.v}
								>
									{opt.l}
								</button>
							{/each}
						</div>

						<!--
							Monday, Tuesday and Wednesday as one block.

							It was three blocks: three to edit, three to move, three to
							delete, and nothing saying they were the same thing. The block's
							own weekday stays the first of these, so every reading of "which
							day is this on" still has an answer.
						-->
						{#if recurrenceKind === 'weekdays'}
							<div class="seg flex-wrap" role="group" aria-label={t('tasks.plan.someDays')}>
								{#each weekdayNames as day, i (i)}
									<button
										type="button"
										aria-pressed={recurrenceDays.includes(i)}
										onclick={() =>
											(recurrenceDays = recurrenceDays.includes(i)
												? recurrenceDays.filter((d) => d !== i)
												: [...recurrenceDays, i].sort((a, b) => a - b))}
									>
										{day.slice(0, 3)}
									</button>
								{/each}
							</div>
							{#each recurrenceDays as day (day)}
								<input type="hidden" name="recurrenceWeekday" value={day} />
							{/each}
						{/if}

						{#if recurrenceKind === 'weeks' || recurrenceKind === 'days'}
							<label class="flex items-center gap-2 text-sm text-gray-700">
								{t('tasks.plan.every')}
								<NumberBox
									autocomplete="off"
									name="recurrenceInterval"
									min="1"
									max={MAX_INTERVAL}
									bind:value={recurrenceInterval}
									class="w-20"
								/>
								{recurrenceKind === 'weeks' ? 'weeks' : 'days'}
							</label>
						{:else if recurrenceKind === 'monthly'}
							<label class="flex items-center gap-2 text-sm text-gray-700">
								{t('tasks.plan.day')}
								<NumberBox
									autocomplete="off"
									name="recurrenceMonthDay"
									min="1"
									max="31"
									bind:value={recurrenceMonthDay}
									class="w-20"
								/>
								{t('tasks.plan.ofEachMonth')}
							</label>
							{#if recurrenceMonthDay > 28}
								<span class="text-xs text-gray-500">
									{t('tasks.plan.fallsOnTheLastDay')}
								</span>
							{/if}
						{/if}

						<!--
							Every rhythm starts somewhere, not only the every-N ones.

							Without this, "every week on Saturday" was a claim about every
							Saturday there has ever been: walking the plan back a month
							generated a routine invented in September onto days in August.
						-->
						<label class="flex items-center gap-2 text-sm text-gray-700">
							{t('tasks.plan.countingFrom')}
							<input
								autocomplete="off"
								name="recurrenceAnchor"
								type="date"
								required={recurrenceKind === 'weeks' || recurrenceKind === 'days'}
								bind:value={recurrenceAnchor}
								class="border border-gray-300 px-2 py-1 text-sm shadow-sm focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-none"
							/>
						</label>
					</div>
				{/if}

				<!--
					The grid, not hand-picked widths.

					These rows used to be `flex` with `w-36`/`w-28`/`w-24` on the
					labels, which squeezed three controls side by side on a 390px
					screen and wrapped every label into two lines. FormGrid stacks
					them full width below `sm` and lines them up above it.
				-->
				<FormGrid>
					<!--
						The weekday is only a question for a rule that has weekdays.

						"Every 2 days" was asked which weekday it was on, which means
						nothing — 7 is odd, so a block every other day lands on every
						weekday in turn — and the field was required, so a rhythm that
						has no weekday could not be saved without answering it. Monthly
						is the same: the day of the month is the answer and the weekday
						is noise. Both keep a weekday in the database, because that is
						what the rule falls back to if somebody switches to weekly.
					-->
					{#if repeat === 'weekly' && (recurrenceKind === 'weekly' || recurrenceKind === 'weeks')}
						<Field label={t('tasks.plan.day')} span={4} required>
							<Picker
								name="weekday"
								required
								value={String(formWeekday)}
								options={weekdayNames.map((day, i) => ({ value: String(i), label: day }))}
								onpick={(next) => (formWeekday = Number(next))}
								label={t('tasks.plan.day')}
							/>
						</Field>
					{:else if repeat === 'weekly'}
						<!--
							Still posted, so the block keeps a weekday to fall back on.

							Nothing is drawn here: which day of the month, and what an
							every-N rhythm counts from, are both controls in the How often
							panel. This used to restate them read-only as "set above",
							which was wrong as well as redundant — the date it named had
							no control anywhere.
						-->
						<input type="hidden" name="weekday" value={formWeekday} />
					{:else}
						<Field label={t('ui.date')} span={4} required>
							<input
								autocomplete="off"
								name="date"
								type="date"
								required
								min={data.today}
								bind:value={formDate}
								class="input"
							/>
						</Field>
					{/if}
					<Field label={t('tasks.plan.time')} span={4} required>
						<input
							autocomplete="off"
							bind:this={timeInput}
							name="startTime"
							type="time"
							required
							bind:value={formStartTime}
							class="input"
						/>
					</Field>
					<Field label={t('tasks.plan.duration')} span={4} hint={t('tasks.plan.minutes')}>
						<DurationBox
							autocomplete="off"
							name="durationMinutes"
							min="15"
							step="15"
							bind:value={formDuration}
						/>
					</Field>
				</FormGrid>

				<!-- The task brings its own notes, ratings and notebook. -->
				{#if slotMode !== 'task'}
					<FormGrid>
						<!--
							Optional in every mode, and the same size in every mode.

							It was required for a category block, on the reasoning that such a
							block has no name of its own — but it does: `schedule.ts` already
							falls back to the category's name, so an hour of "health" with
							nothing written on it draws as "health", which is exactly what it
							is. What the requirement actually bought was a star, a placeholder
							and a taller box appearing the moment somebody changed the mode,
							which is the form moving under a press.
						-->
						<Field label={t('ui.notes')} span={12}>
							<!--
								Notes, not a label.

								It was one line called "Label", which is what it looked like from
								the database's side and not what anybody uses it for: what goes
								here is what the thing actually is, and often what you need to
								remember about it. It takes as much as you want to write; the
								grid shows the first line, because a block is a rectangle an
								hour tall and a paragraph does not fit in one.
							-->
							<MarkdownBox
								bind:element={labelBox}
								bind:value={formLabel}
								name="label"
								rows={3}
								autocomplete="off"
								placeholder={t('tasks.plan.eGDentist')}
								maxlength={MAX_BLOCK_NOTES}
								preview="written"
							/>
							<!-- The same attachments a task's notes take: a block is as often
							     a screenshot or a thing said out loud. -->
							<PictureAttach target={labelBox} />
							<RecordingAttach target={labelBox} />
						</Field>
					</FormGrid>

					<FormGrid>
						<!--
							The reminder, where the block is.

							Not a page of its own and not a clock reading: a reminder is a
							property of the thing being planned — "tell me ten minutes before
							gym" — said once, applying to every occurrence of it. Each
							occurrence gets its own nudge as it appears.
						-->
						<RemindLead bind:value={remindLead} bind:more={moreLeads} />
					</FormGrid>

					<MoreOptions label={t('tasks.plan.urgencyEaseInterest')} count={ratingsSet}>
						{#each RATINGS as r (r)}
							<div class="col-span-12 sm:col-span-4">
								<RatingPicker rating={r} bind:value={formRatings[r]} />
							</div>
						{/each}
					</MoreOptions>

					<!-- What it is part of: the subject a task in the same notebook is
					     filed under, which is where a block made from one comes from. -->
					<FormGrid>
						<NotebookField
							notebooks={data.notebooks}
							holds="tasks"
							bind:value={formNotebookId}
							span={12}
						/>
					</FormGrid>

					{#key formOpenings}
						<AttributeFields
							fold
							bind:pairs={formAttributes}
							present={ATTRIBUTE_FORM.present}
							suggestions={mergeSuggestions(t, data.plugins)}
							hint={t('attributes.readByPlugins')}
						/>
					{/key}
				{/if}
			</form>

			<!-- Skip and delete belong to a block that already exists; a new one has
			     nothing to show here. -->
			{#if editingKind}
				<div class="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3">
					{#if editingBlockId !== null}
						<!--
							The tick, from the grid. The board is where a day is worked,
							but half the time the form is open because somebody glanced at
							the plan and thought "that did happen" — so the answer lives
							next to Skip, and leads. Done is blue, like every done here.
						-->
						{@const tickDate = editingKind === 'slot' ? selectedDateStr() : formDate}
						{@const tickKey = `${editingKind === 'slot' ? 's' : 'x'}${editingBlockId}|${tickDate}`}
						{@const ticked = data.marks[tickKey] === 'done'}
						{@const measuring =
							!ticked &&
							slotMode === 'workout' &&
							tickedWorkout &&
							tickedWorkout.measures.length > 0}
						<!-- The form takes the whole row when it is carrying the measures,
						     so the panel is the width of the dialog rather than a column
						     squeezed against the buttons beside it. -->
						<form
							method="post"
							action="?/setStatus"
							class={measuring ? 'w-full' : ''}
							use:enhance={() =>
								async ({ update }) =>
									update()}
						>
							<input type="hidden" name="kind" value={editingKind} />
							<input type="hidden" name="refId" value={editingBlockId} />
							<input type="hidden" name="date" value={tickDate} />
							<input type="hidden" name="status" value={ticked ? 'todo' : 'done'} />

							<!--
								How much of it you actually did, asked where you tick it off.
								
								A workout says what it measures — pull ups, rows — and the
								moment somebody knows what they managed is the moment they
								are marking it done. Sending them to Health afterwards is
								asking twice, and the second ask is the one that does not
								happen. Blank is fine: a session with nothing measured is
								still a session.
							-->
							{#if measuring && tickedWorkout}
								<input type="hidden" name="workoutId" value={tickedWorkout.id} />
								<!--
									Two measures fit side by side on anything but a phone.

									One per line in a box a third of the dialog wide left the
									rest of the row empty and the labels truncating inside it
									— a panel of three fields taking six lines of height and a
									third of the width, beside nothing.
								-->
								<div class="mb-3 border border-gray-200 bg-gray-50 px-3 py-2.5">
									<span class="eyebrow text-gray-500">{t('tasks.plan.howMuchYouDid')}</span>
									<div class="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
										{#each tickedWorkout.measures as measure, index (index)}
											<label class="flex items-center gap-2">
												<span class="min-w-0 flex-1 truncate text-sm text-gray-900"
													>{measure.activity}</span
												>
												<input type="hidden" name="measureActivity" value={measure.activity} />
												<NumberBox
													name="measureAmount"
													min="0"
													step="any"
													bind:value={measureAmounts[index]}
													class="tabular w-20 shrink-0"
												/>
												<span class="w-10 shrink-0 truncate text-sm text-gray-500"
													>{measure.unit}</span
												>
												<input type="hidden" name="measureUnit" value={measure.unit} />
											</label>
										{/each}
									</div>
								</div>
							{/if}
							<button
								type="submit"
								title={ticked ? t('tasks.plan.putItBackToPending') : t('tasks.plan.itHappened')}
								class="btn {ticked ? '' : 'btn-primary'}"
								aria-pressed={ticked}
							>
								{ticked ? t('tasks.plan.doneUndo') : t('tasks.plan.markAsDone')}
							</button>
						</form>
					{/if}

					{#if editingKind === 'slot' && editingBlockId !== null}
						<!-- Skipping and deleting are different intentions on a recurring block:
					     one drops a single occurrence, the other stops it happening at all.
					     The skip is reversible from the same spot, so a misclick costs nothing. -->
						{@const skipped = isSlotSuppressed(editingBlockId)}
						<form
							method="post"
							action={skipped ? '?/unsuppress' : '?/suppress'}
							use:enhance={() =>
								async ({ update }) =>
									update()}
						>
							<input type="hidden" name="slotId" value={editingBlockId} />
							<input type="hidden" name="date" value={selectedDateStr()} />
							<button
								type="submit"
								title={skipped
									? t('tasks.plan.putThisOccurrenceBack')
									: t('tasks.plan.dropJustThisOneOccurrence')}
								class="border px-3 py-2 text-sm transition {skipped
									? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
									: 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'}"
								>{t('tasks.plan.on', {
									skip: skipped ? t('ui.restore') : t('ui.skip'),
									selectedDateStr: formatWeekDate(selectedDateStr())
								})}</button
							>
						</form>
					{/if}

					<!--
						The same act as dragging the block onto the todo strip, for a
						screen where that drag is awkward — and the one place somebody
						looking for it would think to look. A repeating block can go back
						too: it stops repeating and becomes the task, which takes its past
						days with it, so that one asks first.
					-->
					{#if editingKind}
						<form
							method="post"
							action="?/unscheduleBlock"
							class="flex items-center gap-1"
							use:enhance={() => {
								return async ({ update }) => {
									await update({ reset: false });
									confirmingBackToTodo = false;
									closeForm();
								};
							}}
						>
							<input type="hidden" name="id" value={editingBlockId} />
							<input type="hidden" name="kind" value={editingKind} />
							<input type="hidden" name="date" value={selectedDateStr()} />
							{#if editingKind === 'slot' && !confirmingBackToTodo}
								<button
									type="button"
									class="btn btn-sm"
									title={t('tasks.plan.endsTheRepeat')}
									onclick={() => (confirmingBackToTodo = true)}
								>
									<Icon name="checklist" />{t('tasks.plan.backToToDo')}
								</button>
							{:else if editingKind === 'slot'}
								<button
									type="submit"
									class="btn btn-sm btn-danger"
									title={t('tasks.plan.endsTheRepeat')}
									use:armed
								>
									{t('tasks.plan.endTheRepeat')}
								</button>
								<button
									type="button"
									class="icon-btn"
									title={t('ui.cancel')}
									aria-label={t('ui.cancel')}
									onclick={() => (confirmingBackToTodo = false)}><Icon name="close" /></button
								>
							{:else}
								<button type="submit" class="btn btn-sm" title={t('tasks.plan.takeItOffTheDay')}>
									<Icon name="checklist" />{t('tasks.plan.backToToDo')}
								</button>
							{/if}
						</form>
					{/if}

					{#if editingKind}
						<div class="ml-auto">
							{#if confirmingFormDelete}
								<form
									method="post"
									action={editingKind === 'slot' ? '?/delete' : '?/deleteExceptional'}
									use:enhance={() => {
										return async ({ update }) => {
											await update({ reset: false });
											closeForm();
										};
									}}
								>
									<input type="hidden" name="id" value={editingBlockId} />
									<button type="submit" class="btn btn-danger">
										{editingKind === 'slot'
											? t('tasks.plan.deleteEveryWeekConfirm')
											: t('tasks.plan.deleteConfirm')}
									</button>
								</form>
							{:else}
								<button
									title={t('ui.delete')}
									aria-label={t('ui.delete')}
									type="button"
									onclick={() => (confirmingFormDelete = true)}
									class="btn btn-danger btn-sm"
								>
									<Icon name="trash" />
								</button>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</div>

		{#snippet footer()}
			<button
				type="button"
				class="btn"
				onclick={() => {
					blockDraft = null;
					draftable = false;
					closeForm();
				}}>{t('ui.cancel')}</button
			>
			<button type="submit" form="block-form" class="btn btn-primary">
				{editingKind ? t('tasks.plan.saveBlock') : t('ui.add')}
			</button>
		{/snippet}
	</Modal>

	<!-- The short sheet's save, at the end of its header: see `phoneAction`. -->
	{#snippet phoneAdd()}
		<button
			type="submit"
			form="block-form"
			class="btn btn-primary btn-sm"
			aria-label={t('ui.add')}
			title={t('ui.add')}
		>
			<Icon name="plus" size={16} />
		</button>
	{/snippet}

	{#snippet trayToggle()}
		<!-- Shows and hides the strip; pressed while it is out. The word does
		     not change with it, so pressing it moves nothing. -->
		<StripVerb
			icon="checklist"
			label={t('tasks.plan.toDo')}
			aria-pressed={todosOpen}
			aria-controls="plan-tray-pills"
			onclick={() => (todosOpen = !todosOpen)}
		/>
	{/snippet}

	{#snippet traySort()}
		<SortControl
			value={trayOrder}
			options={TRAY_ORDERS}
			labels={TRAY_ORDER_LABELS}
			direction={trayDirection}
			onpick={(next) => {
				trayOrder = next;
				todosOpen = true;
			}}
			onflip={() => (trayDirection = trayDirection === 'desc' ? 'asc' : 'desc')}
			label={t('todoRows.orderTasksBy')}
		/>
	{/snippet}

	{#if hovered}
		<div
			data-block-hover
			class="pointer-events-none fixed z-50 max-w-[240px] border border-gray-200 bg-white px-3 py-2 shadow-sm"
			style:top="{hovered.top}px"
			style:left="{hovered.left}px"
			style:transform={hovered.flip
				? t('tasks.plan.translatex100Translatex8px')
				: 'translateX(8px)'}
		>
			{#if hovered.message !== null}
				<!-- A reminder has no title: the card is its whole message. -->
				<p class="flex items-center gap-1 text-xs text-gray-600">
					<Icon name="alarm" size={12} />{hovered.timeText}
				</p>
				<div class="mt-1 text-sm text-gray-900"><Written content={hovered.message} compact /></div>
			{:else}
				<p class="text-sm font-medium text-gray-900">{hovered.title}</p>
				<p class="mt-0.5 text-xs text-gray-600">
					{hovered.timeText} · {hovered.durationText}
				</p>
			{/if}
			{#if hovered.categoryName}
				<p class="text-xs text-gray-500">{hovered.categoryName}</p>
			{/if}
			{#if hovered.label}
				<p class="text-xs text-gray-500">{t('tasks.plan.label', { label: hovered.label })}</p>
			{/if}
			{#if hovered.repeats}
				<p class="text-xs text-gray-500">{hovered.repeats}</p>
			{/if}
			{#if hovered.notebookTitle}
				<p class="flex items-center gap-1 text-xs text-gray-500">
					<Icon name="notebook" size={12} />{hovered.notebookTitle}
				</p>
			{/if}
			{#if hovered.state}
				<p class="mt-0.5 text-xs font-medium text-gray-500">{hovered.state}</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	:global(.og-event--inactive) {
		opacity: 0.5;
	}
	/*
	 * The grid is the body of the room's surface, edge to edge — not a card of
	 * its own inside it, with a second border, a second shadow and the empty
	 * strip the calendar keeps for a header toolbar it does not have.
	 */
	.plan-grid :global(.ec) {
		border: 0;
		border-radius: 0;
		box-shadow: none;
	}
	.plan-grid :global(.ec-toolbar) {
		display: none;
	}
	/* On a phone the page carries the hours, so one vertical gesture has one
	   scroller and the calendar header stays with the grid as it passes. */
	@media (max-width: 639px) {
		.plan-grid:not(.plan-month) {
			height: auto;
			min-height: 0;
		}
		.plan-grid:not(.plan-month) :global(.ec-main) {
			overflow: visible;
		}
	}
	/* The phone's week: a day's heading over its rows, in the list's gutters. */
	.plan-agenda-day {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem var(--row-pad-x);
		border-block: 1px solid var(--color-gray-200);
		background-color: var(--color-gray-50);
	}
	.plan-agenda > section:first-child .plan-agenda-day {
		border-block-start: 0;
	}
	.plan-agenda-open {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--control-sm);
	}
	.plan-agenda-none {
		padding: var(--row-pad-y) var(--row-pad-x) var(--row-pad-y) var(--row-text-x);
	}
	.plan-agenda-body {
		display: block;
		min-width: 0;
	}

	/* On the whole screen: the page's own ground behind it, the grid taking
	   every row the controls leave. */
	.plan-surface:fullscreen {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		overflow: hidden;
		padding: 0;
		background: var(--color-gray-100);
	}

	.plan-surface:fullscreen :global(.room-surface) {
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
	}

	.plan-surface:fullscreen :global(.plan-grid) {
		min-height: 0;
		flex: 1;
		height: auto;
	}

	.plan-surface:fullscreen :global(.plan-grid .ec) {
		height: 100%;
	}

	.plan-surface:fullscreen :global(.plan-grid .ec-main) {
		min-height: 0;
		flex: 1;
		overflow: auto;
	}

	/*
	 * The two buttons beside the view on a phone: squares as tall as the
	 * view's row, so the three of them take the line between them rather than
	 * leaving it to the gaps.
	 */
	@media (width < 40rem) {
		.plan-square {
			align-self: stretch;
			aspect-ratio: 1;
			height: auto;
			padding: 0;
			justify-content: center;
		}
	}
</style>
