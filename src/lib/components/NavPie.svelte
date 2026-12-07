<script lang="ts">
	import { goto } from '$app/navigation';
	import { NAV_PLACES, roomFor } from '$lib/sections-nav';
	import { roomTabNames } from '$lib/sections';
	import { placesFor } from '$lib/nav-order';
	import RadialMenu from '$lib/components/RadialMenu.svelte';
	import { cssVarPx } from '$lib/css-length';
	import { useT } from '$lib/i18n';

	const t = useT();

	/**
	 * The eight rooms, under the cursor.
	 *
	 * You already have two ways to move around: the bar, which tells you where
	 * you are, and ⌘K, which is faster than either once you know it exists. This
	 * is the third — the one for somebody on a mouse who does not want to read a
	 * list of ten words every time.
	 *
	 * Deliberately *alongside* the bar rather than instead of it. A navigation
	 * that is slower in week one and faster in week three is a bad trade if
	 * people leave in week one, and the honest way to find out is to use both for
	 * a fortnight and see which one goes untouched.
	 */
	let {
		onopenchange,
		hidden = [],
		/**
		 * The order and the colours this account chose, from the shell.
		 *
		 * Passed in rather than read here, because the bar above and the pie
		 * under the thumb are two renderings of one list and the list has to be
		 * built once. Empty means the app's own order, which is what a page that
		 * has no account behind it gets.
		 */
		order = [],
		colors = null
	}: {
		onopenchange?: (open: boolean) => void;
		hidden?: readonly string[];
		order?: readonly string[];
		colors?: Record<string, string> | null;
	} = $props();

	let open = $state(false);
	let dragging = $state(false);
	let origin = $state({ x: 0, y: 0 });
	let anchor = $state<{ x: number; y: number } | null>(null);
	let inset = $state(0);

	/**
	 * How much of the bottom belongs to the navigation bar.
	 *
	 * On a phone the gesture starts at the very bottom of the screen, so the pie
	 * always needs pushing up — and it has a footer down there of its own.
	 */
	function bottomInset(): number {
		if (typeof window === 'undefined') return 0;
		if (window.innerWidth >= 1024) return 0;
		const px = cssVarPx;
		return px('--mobile-nav-height') + px('--safe-bottom') + 16;
	}

	/**
	 * On the phone the pie does not open under the thumb.
	 *
	 * Its trigger is the raised button in the middle of the bar, so the pie
	 * belongs on that axis — centred, and lifted clear of the hand that opened
	 * it. Opening under the finger put half the rooms behind the thumb and the
	 * bottom ones behind the bar, which is the one thing a menu must not do.
	 */
	function phoneOrigin(): { x: number; y: number } | null {
		if (typeof window === 'undefined' || window.innerWidth >= 1024) return null;
		const px = cssVarPx;
		const bar = px('--mobile-nav-height') + px('--safe-bottom');
		// The ring's outer edge plus a thumb's width above the bar.
		return { x: window.innerWidth / 2, y: window.innerHeight - bar - 200 };
	}

	/*
	 * The wedges, in the order they will be reached.
	 *
	 * The first one is under a right thumb — bottom, just to the right — and the
	 * rest run anti-clockwise from it up the right-hand side. See
	 * `$lib/radial.ts`; the order somebody sets in Preferences is that order,
	 * so "first in the list" and "first under the thumb" are the same sentence.
	 *
	 * No Home wedge, and no Home tab either: the wordmark in the header and the
	 * house in the phone bar are the way back, and a slot spent on "go to the
	 * start" is a slot a real room could have used.
	 */
	/**
	 * What a room's shelves are called, run together under its name.
	 *
	 * A room is a word — Health, Notebooks — and the word does not say whether
	 * the thing you are after is in there. The tab names do, and they come
	 * from `ROOM_TABS`, which is what the rooms' own strips draw, so the wheel
	 * cannot promise a tab the room does not have.
	 *
	 * The line wraps on a phone, and only after a bar: the spaces inside a
	 * tab's name and before the bar are non-breaking, so a shelf is never cut
	 * in two and a line never starts with the bar.
	 */
	const NBSP = '\u00a0';
	const TAB_SEPARATOR = `${NBSP}| `;

	const wedges = $derived(
		placesFor(NAV_PLACES, { order, colors })
			.filter((r) => !(r.hide && hidden.includes(r.hide)))
			.map((r) => ({
				key: r.key,
				label: t(r.name),
				icon: r.icon,
				color: r.accent,
				tabs: roomTabNames(t, r.key, hidden)
					.map((name) => name.replaceAll(' ', NBSP))
					.join(TAB_SEPARATOR)
			}))
	);

	export function summon(e: PointerEvent) {
		// Take the gesture before the browser can. Without this a press-and-hold
		// on a phone becomes a text selection or a scroll, and the release that
		// should have chosen a wedge never reaches us.
		e.preventDefault();
		const button = e.currentTarget as Element | null;
		button?.setPointerCapture?.(e.pointerId);

		// The finger, for telling a tap from a drag…
		origin = { x: e.clientX, y: e.clientY };
		// …and, on a phone, where the ring is actually drawn.
		anchor = phoneOrigin();
		dragging = e.pointerType !== 'mouse' || e.button === 0;
		inset = bottomInset();
		open = true;
	}

	function enter(key: string) {
		open = false;
		const room = roomFor(key);
		// The destinations are a fixed list in `sections-nav.ts`, not user input.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		if (room) goto(room.href);
	}
</script>

<RadialMenu
	items={wedges}
	name="rooms"
	{open}
	{origin}
	{anchor}
	{dragging}
	bottomInset={inset}
	onvisible={(v) => onopenchange?.(v)}
	onselect={enter}
	onclose={() => (open = false)}
/>
