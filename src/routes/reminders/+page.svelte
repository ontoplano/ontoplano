<script lang="ts">
	import LeadBox from '$lib/components/LeadBox.svelte';
	import PickOne from '$lib/components/PickOne.svelte';
	import { leadLabel } from '$lib/reminder-lead';

	/** The three things a reminder can be said once for, in the order they are shown. */
	const RULE_GROUPS: {
		kind: 'activity' | 'category' | 'tag';
		title: PlainKey;
		hint: PlainKey;
		choose: PlainKey;
		/** The tour's anchor, on the first group only. */
		tour?: string;
	}[] = [
		{
			kind: 'activity',
			title: 'reminderRules.activities',
			hint: 'reminderRules.activitiesHint',
			choose: 'reminderRules.chooseActivity',
			tour: 'reminder-rules'
		},
		{
			kind: 'category',
			title: 'reminderRules.categories',
			hint: 'reminderRules.categoriesHint',
			choose: 'reminderRules.chooseCategory'
		},
		{
			kind: 'tag',
			title: 'reminderRules.tags',
			hint: 'reminderRules.tagsHint',
			choose: 'reminderRules.chooseTag'
		}
	];
	/** What each group's add row has picked, so a save can clear it. */
	let ruleTarget = $state<Record<(typeof RULE_GROUPS)[number]['kind'], string>>({
		activity: '',
		category: '',
		tag: ''
	});
	import { momentOf } from '$lib/when';
	import { sliding } from '$lib/actions/sliding';
	import { useWhen } from '$lib/when-context.svelte';
	import { timeOf } from '$lib/when';
	import NumberBox from '$lib/components/NumberBox.svelte';
	import RingerHealth from '$lib/components/RingerHealth.svelte';
	import TabbedRoom from '$lib/components/TabbedRoom.svelte';
	import { glyphFor, routeGlyph } from '$lib/glyphs';
	import { browser } from '$app/environment';
	import { enhance } from '$lib/enhance';
	import Banner from '$lib/components/Banner.svelte';
	import { inPhoneApp } from '$lib/instance-choice';
	import {
		askPhoneToNotify,
		openPhoneNotificationSettings,
		phonePermission
	} from '$lib/phone-notifications';
	import RoomSurface from '$lib/components/RoomSurface.svelte';
	import SettingGroup from '$lib/components/SettingGroup.svelte';
	import SettingRow from '$lib/components/SettingRow.svelte';
	import { setRoomAction } from '$lib/room-action.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { alarmsChanged } from '$lib/alarms';
	import Field from '$lib/components/Field.svelte';
	import FormGrid from '$lib/components/FormGrid.svelte';
	import EmptyState from '$lib/components/EmptyState.svelte';
	import FormError from '$lib/components/FormError.svelte';
	import Icon, { type IconName } from '$lib/components/Icon.svelte';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import OneLine from '$lib/components/OneLine.svelte';
	import MarkdownBox from '$lib/components/MarkdownBox.svelte';
	import PictureAttach from '$lib/components/PictureAttach.svelte';
	import RecordingAttach from '$lib/components/RecordingAttach.svelte';
	import Written from '$lib/components/Written.svelte';
	import { titleLine } from '$lib/markdown-plain';
	import FilterBar from '$lib/components/FilterBar.svelte';
	import SearchField from '$lib/components/SearchField.svelte';
	import ShowingCount from '$lib/components/ShowingCount.svelte';
	import ReminderFields, { SAY_ROWS } from '$lib/components/fields/ReminderFields.svelte';
	import ReminderWhyNot from '$lib/components/ReminderWhyNot.svelte';
	import { openPicker } from '$lib/open-picker';
	import { hasBeen as clockHasBeen, isTooSoon as clockIsTooSoon } from '$lib/reminder-clock';
	import { armed } from '$lib/actions/armed';
	import { enablePush, pushSupported } from '$lib/push';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import type { ActionData, PageServerData } from './$types';
	import { useT } from '$lib/i18n';
	import type { PlainKey } from '$lib/i18n/keys';

	const t = useT();
	const now = useWhen();

	let { data, form }: { data: PageServerData; form: ActionData } = $props();

	/*
	 * The hour a dateless alarm goes off, written the way this reader reads a
	 * clock. `data.clock.dayStart` is the stored `HH:MM`, which is the right thing
	 * to compare against and the wrong thing to show: the rows above say
	 * "6:00 AM" for somebody on a twelve-hour clock while the form promised
	 * "06:00".
	 */
	const dayStartSaid = $derived(timeOf(`2000-01-01T${data.clock.dayStart}`, now()));

	/**
	 * Everything with a time on it.
	 *
	 * Reminders were scattered — a block carried one, a birthday made one — and
	 * the only way to see what was coming was to wait for it. This is the list,
	 * and the place to set one that is about nothing at all.
	 */
	/**
	 * What each kind is called, and what it looks like.
	 *
	 * A glyph per kind rather than the same clock six times: a list where every
	 * row carries the identical icon is a list where the icon column is wasted,
	 * and "which of these is a bill" is the question somebody scanning it is
	 * actually asking. A kind that is about a place wears that place's glyph,
	 * from `$lib/glyphs`; a cake is a birthday everywhere.
	 */
	const KINDS: Record<string, { label: PlainKey; icon: IconName }> = {
		instance: { label: 'app.blocks', icon: routeGlyph('/calendar/calendar')! },
		todo: { label: 'app.todos', icon: routeGlyph('/calendar/todo')! },
		free: { label: 'app.alarms', icon: 'alarm' },
		review: { label: 'app.theWeeklyReview', icon: routeGlyph('/calendar/review')! },
		bill: { label: 'app.bills', icon: routeGlyph('/finance/bills')! },
		person: { label: 'app.birthdays', icon: 'cake' },
		day: { label: 'app.theEndOfTheDay', icon: 'moon' }
	};

	const kindOf = (key: string) => KINDS[key] ?? { label: key, icon: 'alarm' as IconName };

	/**
	 * The windows worth a button. Anything else goes in the box beside them.
	 *
	 * One and three are here because "what is today" and "what is this weekend"
	 * are the two questions somebody actually opens this page with; a week was
	 * the shortest answer on offer and it is longer than either of them.
	 */
	const WINDOWS = [1, 3, 5, 7, 15, 30, 60];

	/**
	 * Whether this browser can be reached at all.
	 *
	 * Everything about a notification — the permission, the service worker,
	 * installing the app — needs a secure context, and the browser signals that
	 * by making the APIs not exist rather than by refusing. So the page has to
	 * check the context itself, or it silently offers something that cannot work.
	 */
	let insecure = $state(false);
	let origin = $state('');

	/**
	 * Whether this browser has been told it may interrupt.
	 *
	 * The ask lives here rather than floating over the app, because this is the
	 * page somebody is on when they have decided they want to be reminded — and
	 * a browser will only take the question from a click, so it has to be a
	 * button somewhere. Read once on mount: `Notification` does not exist at all
	 * in an insecure context, and asking during render would run on the server.
	 */
	let allowed = $state(true);
	let asking = $state(false);

	/**
	 * Whether Android has refused for good, which is a different button.
	 *
	 * After two noes the permission dialog is never shown again: asking a third
	 * time returns "denied" without anything appearing on screen, so an "Allow
	 * notifications" button there is a button that does nothing. That state gets
	 * the settings screen instead.
	 */
	let refused = $state(false);

	/**
	 * …and whether this page can talk to the phone at all.
	 *
	 * The shell injects its plugins into its own origin and no further, so an
	 * instance shown inside the app cannot ask Android anything. Offering
	 * "Allow notifications" there is offering a button that cannot work, and
	 * saying Android refused is saying something nobody knows.
	 */
	let unreachable = $state(false);

	/**
	 * Permission and a push subscription are two different things, and both are
	 * asked for at once. Granting permission alone raises notifications while the
	 * app is open and nothing whatsoever once it is closed, which is the state
	 * this whole feature exists to leave.
	 */
	async function allow() {
		asking = true;
		try {
			// In the phone app it is Android being asked, not the browser: this
			// web view has no Push API to subscribe to, and the alarms are booked
			// with the system instead.
			if (inPhoneApp()) {
				allowed = await askPhoneToNotify(t);
				refused = !allowed;
			} else await enablePush(page.data.pushKey ?? null);
		} finally {
			asking = false;
			if (!inPhoneApp())
				allowed = typeof Notification !== 'undefined' && Notification.permission === 'granted';
		}
	}

	/**
	 * The alarm being written, bound out of `ReminderFields` so a save can
	 * clear it. The rules about it — which day, which time, why not — are the
	 * fields' own.
	 */
	let day = $state('');
	let time = $state('');
	let say = $state('');
	let audible = $state(false);
	let ready = $state(false);

	/*
	 * How long ago the page's clock was read, for the edit form below: it asks
	 * the same two questions of a row being moved, and a page left open should
	 * not keep offering a floor from an hour ago. A minute is the resolution
	 * the floor is expressed in.
	 */
	const opened = Date.now();
	let since = $state(0);
	$effect(() => {
		if (!browser) return;
		const beat = setInterval(() => (since = Date.now() - opened), 30_000);
		return () => clearInterval(beat);
	});

	const hasBeen = (when: string, at: string) => clockHasBeen(data.clock, since, when, at);
	const isTooSoon = (when: string, at: string) => clockIsTooSoon(data.clock, since, when, at);

	// Seeded from the window in the address and re-seeded when it changes, so
	// pressing 30 leaves the box saying 30 rather than whatever was typed last.
	/**
	 * The window picked in the phone's dialog, waiting for it to close.
	 *
	 * See the dialog's `onclosed`: the screen holds a history entry, and a
	 * navigation fired before that entry is given back is undone by the pop.
	 */
	let chosen = $state<number | null>(null);

	/** Whether the phone's how-far dialog is open. */
	let ranging = $state(false);
	let howFar = $state<number>(0);
	$effect(() => {
		howFar = data.days;
	});

	/**
	 * Look further ahead without moving the page.
	 *
	 * These were links, and a link is a navigation: SvelteKit puts you back at
	 * the top of the document, which on a phone means pressing "30" throws you
	 * away from the control you just pressed. `noScroll` and `keepFocus` say
	 * that the address changed and nothing else did — which is the truth, since
	 * only one card's contents depend on it.
	 */
	function look(days: number, past = data.past) {
		const wanted = Math.max(1, Math.min(data.maxDays, Math.trunc(days) || data.days));
		howFar = wanted;
		// The path is resolved; the rule cannot see through the appended query.
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(`${resolve('/reminders')}?days=${wanted}${past ? '&past=1' : ''}`, {
			noScroll: true,
			keepFocus: true,
			replaceState: true
		});
	}

	onMount(() => {
		insecure = !window.isSecureContext;
		origin = `${location.protocol}//${location.host}`;
		if (inPhoneApp())
			phonePermission().then((answer) => {
				allowed = answer === 'granted';
				refused = answer === 'denied';
				unreachable = answer === 'unreachable';
			});
		else allowed = typeof Notification !== 'undefined' && Notification.permission === 'granted';
	});

	/**
	 * What is coming: the rows that exist and the ones that do not yet.
	 *
	 * A birthday becomes a row on the morning of it and a bill on the day it
	 * wants paying, which is right for firing them and useless for showing
	 * somebody what is ahead. The derived ones have no id, so they carry no
	 * buttons — there is nothing to dismiss about a birthday in November.
	 */
	type Listed = {
		key: string;
		id: number | null;
		message: string;
		remindAt: string;
		subjectKind: string;
		shown: boolean;
		/** Whether it will make a noise, which is worth seeing before it does. */
		audible: boolean;
		/**
		 * What the row itself says about sound, which is not the same question.
		 *
		 * Null is "whatever this kind does", and an editor has to be able to
		 * show that and put it back — a resolved boolean cannot tell a reminder
		 * that was silenced from one that is silent because bills are.
		 */
		chosen: { audible: boolean | null; ringtoneId: number | null };
	};

	const upcoming = $derived<Listed[]>(
		[
			...data.reminders
				// A dismissed reminder is hidden from what is coming and is the
				// whole point of looking back — "did I actually deal with that?"
				.filter((r) => data.past || !r.dismissedAt)
				.map((r) => ({
					key: `set:${r.id}`,
					id: r.id,
					message: r.message,
					remindAt: r.remindAt,
					subjectKind: r.subjectKind,
					shown: Boolean(r.deliveredAt),
					audible: r.audible,
					chosen: r.chosen
				})),
			...data.upcoming.map((u, i) => ({
				key: `soon:${i}`,
				id: null,
				message: u.message,
				remindAt: u.at,
				subjectKind: u.kind,
				shown: false,
				// Not a row yet, so it carries nothing of its own — what it will
				// sound like is whatever its kind is set to on the day.
				audible: data.sounds.find((c) => c.kind === u.kind)?.audible ?? false,
				chosen: { audible: null, ringtoneId: null }
			}))
		].sort((a, b) =>
			// Looking back, the one you want is the last one that fired.
			data.past ? b.remindAt.localeCompare(a.remindAt) : a.remindAt.localeCompare(b.remindAt)
		)
	);

	/** Words to look for in what the reminders say. */
	let looking = $state('');
	const shownReminders = $derived.by(() => {
		const wanted = looking.trim().toLowerCase();
		return wanted ? upcoming.filter((r) => r.message.toLowerCase().includes(wanted)) : upcoming;
	});

	/*
	 * A reminder's time is wall clock in the account's zone, and stays a string.
	 *
	 * Turning it into a `Date` first reads it in whichever zone the machine
	 * doing the reading is set to, and the formatter then shifts it into the
	 * account's — so on a box at −03:00 held by an account on UTC, a reminder
	 * typed for 11:55 PM was listed at 2:55 the next morning. `momentOf` knows
	 * a naive string for what it is; handing it the string is the fix.
	 */
	function when(at: string): string {
		return momentOf(at, now(), { weekday: 'short', year: undefined });
	}

	let confirmingDelete = $state<number | null>(null);

	/**
	 * The one being changed, and the answers it started with.
	 *
	 * A reminder used to be a thing you could make and unmake and nothing in
	 * between, so moving an alarm five minutes or giving a silent one a sound
	 * meant deleting it and typing it out again. The editor is the same four
	 * questions the form above asks, opened on the row itself: it is one
	 * reminder being changed, and a form somewhere else on the page would leave
	 * somebody wondering which one it was about.
	 *
	 * Held here rather than in each row so that opening one closes the last —
	 * two open editors are two answers to "what am I changing".
	 */
	let editing = $state<number | null>(null);

	/** Whether the "set one" dialog is open. */
	let setting = $state(false);

	/*
	 * The screen's one verb, in the corner every screen keeps it in — drawn by
	 * the bar, not by this page. See `$lib/room-action`.
	 */
	setRoomAction(() => ({
		label: t('reminders.newReminder'),
		run: () => (setting = true),
		kbd: 'n',
		tour: 'set-alarm'
	}));

	function handleKeydown(e: KeyboardEvent) {
		const target = e.target as HTMLElement | null;
		if (
			target instanceof HTMLInputElement ||
			target instanceof HTMLTextAreaElement ||
			target instanceof HTMLSelectElement ||
			target?.isContentEditable
		)
			return;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.key === 'n' && !setting && !ranging) {
			e.preventDefault();
			setting = true;
		}
	}
	let editDay = $state('');
	let editTime = $state('');
	let editSay = $state('');
	/** The edit form's box, so a picture or a recording lands at its cursor. One is open at a time. */
	let editBox = $state<HTMLTextAreaElement>();
	/** "kind" is the row saying nothing and following its kind's setting. */
	let editSound = $state<'kind' | 'on' | 'off'>('kind');
	let editTone = $state('');

	function edit(reminder: Listed) {
		if (reminder.id === null) return;
		confirmingDelete = null;
		editing = reminder.id;
		editDay = reminder.remindAt.slice(0, 10);
		editTime = reminder.remindAt.slice(11, 16);
		editSay = reminder.message;
		editSound =
			reminder.chosen.audible === null ? 'kind' : reminder.chosen.audible === true ? 'on' : 'off';
		editTone = reminder.chosen.ringtoneId === null ? '' : String(reminder.chosen.ringtoneId);
	}
	/** Playing one, so choosing a sound does not mean setting an alarm to hear it. */
	let audio: HTMLAudioElement | undefined = $state();

	function preview(url: string) {
		if (!audio) return;
		audio.src = url;
		void audio.play().catch(() => {
			/* a browser that will not play without a gesture is not an error */
		});
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<audio bind:this={audio} class="hidden"></audio>

<TabbedRoom title={t('reminders.reminders')} room="reminders" label={t('reminders.reminders')}>
	<div class="space-y-4">
		<FormError message={form?.message} />

		<!--
		Whether this phone will actually ring, before anything about reminders.

		It draws nothing outside the app — there is no shell to ask — so on a
		browser this row does not exist. Inside the app it is the first thing on
		the page, because "will this wake me" is the question the rest of the
		screen assumes the answer to.
	-->
		<RingerHealth />

		<!--
		Why nothing arrives, when nothing can.
		
		Notifications, service workers and installing as an app all need a secure
		context. `http://192.168.1.50:1493` is not one — `localhost` counts only
		on the machine it runs on, which is exactly what a phone on the same
		network is not. The browser's answer is to make `Notification` not exist,
		so without this the app does nothing, says nothing, and looks broken
		rather than unsupported.
	-->
		{#if insecure}
			<Banner kind="warning">
				{t('reminders.nothingCanReachThisBrowser')}
				<span class="tabular">{origin}</span>{t('reminders.onTheMachineRunning')}
				<span class="tabular">{t('reminders.localhost')}</span>
				{t('reminders.countsAsSecureFromAnother')}
				<span class="tabular">{t('reminders.makeHttpsLocal')}</span>
				{t('reminders.servesItOverHttpsWith')}
			</Banner>
		{/if}

		<!--
		The one button that makes any of this arrive.

		Only where it can work: an insecure context has no `Notification` to ask,
		and a browser with no push support gets the banner rather than a button
		that would do half the job. It disappears once granted, since permission
		is permanent and a settled question does not need a row.
	-->
		<!--
		The app, showing an instance that is not the copy it carries.

		This page cannot ask the phone anything — the shell's plugins reach its
		own origin and no further — but the INSTANCE knows, because the instance
		is what minted the key the phone rings with. So it is answered from the
		account rather than asserted: a phone that has been set up is told its
		reminders arrive with the app closed, which they do, and one that has
		not is sent to the screen that arranges it.

		It used to say, to every phone, that reminders "arrive only while
		ontoplano is open" — true before the phone could ring for a served
		instance at all, and a flat contradiction of the Preferences screen ever
		since.
	-->
		{#if !insecure && unreachable && data.ringsOnAPhone}
			<p class="mb-4 max-w-2xl text-sm leading-relaxed text-gray-500">
				{t('reminders.remindersFromHereRingOn')}
				<a href={resolve('/settings/preferences')} class="underline underline-offset-2"
					>{t('reminders.preferences')}</a
				>
				{t('reminders.stopsThatOrSetsIt')}
			</p>
		{:else if !insecure && (!allowed || unreachable)}
			<Banner kind="warning">
				<div class="flex flex-wrap items-center gap-3">
					<span>
						{#if unreachable}
							{t('reminders.thisPhoneIsNotSet')}
						{:else if refused}
							{t('reminders.androidHasRefusedNotificationsAnd')}
						{:else if inPhoneApp()}
							{t('reminders.thisPhoneHasNotBeen')}
						{:else}
							{t('reminders.thisBrowserHasNotBeen')}
						{/if}
					</span>
					{#if unreachable}
						<!-- The one press that arranges it is on Preferences: this page is
					     on the instance's origin, where the app's own plugins do not
					     reach, and the handshake needs the copy the phone carries. -->
						<a href={resolve('/settings/preferences')} class="btn btn-primary"
							>{t('reminders.setItUp')}</a
						>
					{:else if refused}
						<button type="button" class="btn btn-primary" onclick={openPhoneNotificationSettings}>
							{t('reminders.openThePhoneSSettings')}
						</button>
					{:else}
						<button type="button" class="btn btn-primary" onclick={allow} disabled={asking}>
							{asking ? t('reminders.asking') : t('reminders.allowNotifications')}
						</button>
					{/if}
				</div>
				<!--
				And the sentence about push, which is not the phone app's problem.

				Android's web view has no Push API, so inside the app that line was
				always shown — telling somebody who is holding the app to install it
				as an app. The app does not need push: it books the reminders with
				Android itself while it is open, and they arrive whether or not it
				is.
			-->
				{#if !pushSupported() && !inPhoneApp()}
					<p class="mt-2 text-sm">
						{t('reminders.thisBrowserHasNoPush')}
					</p>
				{/if}
			</Banner>
		{/if}

		<!--
		The alarm clock.

		A reminder about nothing: a time and a sentence. It shows wherever
		notifications are on; it only makes a noise if you say so here, because a
		thing that beeps without being asked is a thing whose sound gets turned
		off for good.
	-->
		<!--
		Setting one is a question, so it is asked in a dialog.

		It was a card at the top of the page: a form you had to scroll past
		every time you came here to look at what was already set, which is the
		commoner reason to open this screen by far.
	-->
		<Modal
			bind:open={setting}
			title={t('reminders.setOne')}
			description={t('reminders.aDayAndWhatTo')}
			size="lg"
		>
			<form
				method="post"
				action="?/create"
				use:enhance={() => {
					return async ({ result, update }) => {
						await update({ reset: false });
						// Cleared by hand rather than by `reset`, which blanks a date
						// back to nothing — the default is today, and a form that
						// forgets what day it is asks for it again every time.
						if (result.type === 'success') {
							day = data.clock.today;
							time = '';
							say = '';
							audible = false;
							// And out of the way: the thing you just set is a row on the
							// list this dialog is sitting on top of, and a page that looks
							// unchanged after a save is a page that looks broken.
							setting = false;
							// Booked with the phone now rather than whenever the app
							// next happens to be reopened.
							alarmsChanged();
						}
					};
				}}
				class="space-y-3"
			>
				<FormGrid>
					<ReminderFields
						clock={data.clock}
						ringtones={data.ringtones}
						bind:day
						bind:time
						bind:say
						bind:audible
						bind:ready
					>
						{#snippet action()}
							<!--
								Off until there is something to set.

								It looked pressable with the fields empty, so pressing it did
								nothing visible and read as a broken button — the browser's own
								validation message is easy to miss on a phone, and a control
								that cannot work should not look like one that can.
							-->
							<button
								type="submit"
								disabled={!ready}
								class="btn btn-primary btn-sm ml-auto"
								title={ready
									? t('reminders.setThisReminder')
									: hasBeen(day, time) || isTooSoon(day, time)
										? t('reminders.thatTimeHasAlreadyBeen2')
										: t('reminders.aDayAndSomethingTo')}
							>
								{t('reminders.setIt')}
							</button>
						{/snippet}
					</ReminderFields>
				</FormGrid>
			</form>
		</Modal>

		<!--
		What is coming, and how far ahead you are asking.

		The window is in the address bar rather than in a preference: it is a
		question you ask once — "and what about November?" — not a setting you
		keep, and this way the answer is a link you can send yourself.
	-->
		<!--
		The list and the controls that choose it, and the settings for how it
		sounds, as one surface: the window along the top, the list under it,
		then a band per setting. They were three cards on the page ground, the
		first wearing a heading that repeated what its own controls said.
	-->
		<RoomSurface>
			<!--
				The same strip every list has: what to look for and how many are
				showing, then which way and how far the list looks — kept out on
				the strip at every width, on a line of their own on a phone.
			-->
			<div class="controls-sm border-b border-gray-200 p-4" data-tour="reminder-window">
				<FilterBar
					name="reminders"
					on={looking.trim() !== ''}
					onclear={() => (looking = '')}
					inlineBelow
				>
					{#snippet lead()}
						<SearchField bind:value={looking} label={t('reminders.searchReminders')} />
					{/snippet}
					{#snippet count()}
						<ShowingCount
							total={upcoming.length}
							shown={shownReminders.length}
							said={(count) => t('reminders.showingCount', { count })}
						/>
					{/snippet}
					{#snippet inline()}
						<!-- One box, so a phone's line shares itself between the two
						     controls it has there, and a wider one keeps the windows
						     at their own width rather than squeezing them to fit. -->
						<div class="flex w-full items-center gap-2 max-sm:[&>*]:flex-1">
							<!--
				Which way the window points.

				The same number of days, forwards or backwards. It sits first
				because it changes what every other control in this row means.
			-->
							<div use:sliding class="seg" role="group" aria-label={t('reminders.whichWayToLook')}>
								<button
									type="button"
									onclick={() => look(data.days, false)}
									aria-pressed={!data.past}
									title={t('reminders.whatIsStillToCome')}
								>
									{t('reminders.ahead')}
								</button>
								<button
									type="button"
									onclick={() => look(data.days, true)}
									aria-pressed={data.past}
									title={t('reminders.whatHasAlreadyGoneOff')}
								>
									{t('reminders.past')}
								</button>
							</div>

							<!--
				On a phone: one button saying how far, and a dialog to change it.

				The seven windows, a number box and a Go button are four controls
				wrapping onto three lines above a list somebody came here to read —
				a row of furniture taller than the thing it filters. The button says
				what the window currently is, which is the only part worth standing
				space; changing it is a question, and questions are asked in dialogs
				here.
			-->
							<button
								type="button"
								class="btn btn-sm sm:hidden"
								onclick={() => (ranging = true)}
								aria-haspopup="dialog"
								title={t('reminders.changeHowFar')}
							>
								{t('reminders.daysCount', { count: data.days })}
								<Icon name="chevron-down" />
							</button>

							<!-- …and on anything wider, where the row fits, all of them at once. -->
							<div
								use:sliding
								class="seg hidden sm:flex"
								role="group"
								aria-label={t('reminders.howFar')}
							>
								{#each WINDOWS as window (window)}
									<button
										type="button"
										onclick={() => look(window)}
										aria-pressed={data.days === window}
										title={data.past
											? t('reminders.theLastDays', { count: window })
											: t('reminders.theNextDays', { count: window })}
									>
										{window}
									</button>
								{/each}
							</div>
							<!-- Any other number of days is asked in the phone's dialog, rather
				     than a number box beside the presets saying the same thing twice. -->
							<button
								type="button"
								class="btn btn-sm hidden sm:inline-flex"
								onclick={() => (ranging = true)}
								aria-haspopup="dialog"
								aria-pressed={!WINDOWS.includes(data.days)}
								title={WINDOWS.includes(data.days)
									? t('reminders.changeHowFar')
									: t('reminders.daysCount', { count: data.days })}
							>
								{t('reminders.somethingElse')}
							</button>
						</div>
					{/snippet}
				</FilterBar>
			</div>

			<!--
			The same windows, stacked, for the phone's button above.

			One column rather than a grid: each row is a whole sentence — "3 days"
			— and they are read down, not scanned across. The one in force is
			marked, so opening this says where you are before it asks where to go.
		-->
			<Modal
				bind:open={ranging}
				title={t('reminders.howFar')}
				size="sm"
				onclosed={() => {
					// Chosen here rather than in the button, because on a phone this
					// dialog holds a history entry and gives it back with
					// `history.back()` — a navigation fired before that pop lands is
					// undone by it, which is why picking a window used to do nothing.
					const wanted = chosen;
					chosen = null;
					if (wanted !== null) look(wanted);
				}}
			>
				<div class="space-y-1">
					{#each WINDOWS as window (window)}
						<button
							type="button"
							class="block w-full px-3 py-2.5 text-left text-sm {data.days === window
								? 'bg-gray-100 font-medium text-gray-900'
								: 'text-gray-700 hover:bg-gray-50'}"
							aria-pressed={data.days === window}
							onclick={() => {
								chosen = window;
								ranging = false;
							}}
						>
							{t('reminders.daysCount', { count: window })}
						</button>
					{/each}

					<form
						onsubmit={(e) => {
							e.preventDefault();
							chosen = Number(howFar);
							ranging = false;
						}}
						class="flex items-center gap-2 border-t border-gray-200 pt-3"
					>
						<label class="sr-only" for="how-far-phone">{t('reminders.somethingElse')}</label>
						<NumberBox
							id="how-far-phone"
							name="days"
							min="1"
							max={data.maxDays}
							bind:value={howFar}
							autocomplete="off"
							title={t('reminders.howManyDaysToCover', { maxDays: data.maxDays })}
							class="w-24"
						/>
						<span class="flex-1 text-xs text-gray-500">{t('reminders.days')}</span>
						<button type="submit" class="btn btn-sm">{t('reminders.go')}</button>
					</form>
				</div>
			</Modal>

			<!-- Named for which way it looks, so the list can be found by what it is. -->
			<section aria-label={data.past ? t('reminders.alreadyBeen') : t('reminders.comingUp')}>
				{#if upcoming.length > 0 && shownReminders.length === 0}
					<EmptyState icon={glyphFor('reminders')!} title={t('reminders.nothingSaysThat')} />
				{:else if upcoming.length === 0}
					<EmptyState
						icon={glyphFor('reminders')!}
						title={data.past ? t('reminders.nothingWentOff') : t('reminders.nothingWaiting')}
						description={data.past
							? t('reminders.remindersThatHaveAlreadyFired')
							: t('reminders.blocksWithAReminderBirthdays')}
					/>
				{:else}
					<ul class="divide-y divide-gray-200">
						{#each shownReminders as reminder (reminder.key)}
							<li class="px-4 py-3">
								<div class="flex items-center gap-3">
									<span
										class="shrink-0 text-gray-500"
										title={t(kindOf(reminder.subjectKind).label)}
									>
										<Icon name={kindOf(reminder.subjectKind).icon} size={14} />
									</span>
									<span class="min-w-0 flex-1">
										<!-- Drawn, not quoted: a picture in it is a stamp-sized picture,
										     not its address. -->
										<Written content={reminder.message} oneLine class="block" />
										<span class="flex items-center gap-1.5 text-xs text-gray-500">
											{t(kindOf(reminder.subjectKind).label)}
											<!-- On a phone the time rides here, so the sentence keeps the width. -->
											<span class="tabular sm:hidden">· {when(reminder.remindAt)}</span>
											{#if reminder.shown}{t('reminders.alreadyShown')}{/if}
											<!-- The one thing about a reminder you want to know before it
									     happens rather than after. -->
											{#if reminder.audible}
												<span class="text-gray-700" title={t('reminders.thisOneMakesASound')}>
													<Icon name="sound" size={12} />
												</span>
											{/if}
										</span>
									</span>
									<span class="tabular hidden shrink-0 text-xs text-gray-500 sm:block"
										>{when(reminder.remindAt)}</span
									>

									{#if reminder.id === null}
										<!-- Nothing to change or remove: it is not a row, it is a date
								     in the address book or on a bill. -->
										<span
											class="hidden shrink-0 sm:block"
											style="width: calc(2 * var(--row-action-size) + 0.25rem)"
										></span>
									{:else if confirmingDelete === reminder.id}
										<form
											data-leaves
											method="post"
											action="?/remove"
											use:enhance={() =>
												async ({ update }) => {
													await update();
													// A reminder that is gone must stop being an alarm.
													alarmsChanged();
												}}
											class="flex shrink-0 gap-1"
										>
											<input type="hidden" name="id" value={reminder.id} />
											<button type="submit" class="btn btn-sm btn-danger" use:armed
												>{t('reminders.confirm')}</button
											>
											<button
												type="button"
												onclick={() => (confirmingDelete = null)}
												class="btn btn-sm"
											>
												{t('ui.cancel')}
											</button>
										</form>
									{:else}
										<div class="list-row-actions">
											<button
												type="button"
												onclick={() =>
													editing === reminder.id ? (editing = null) : edit(reminder)}
												class="icon-btn shrink-0"
												title={t('reminders.changeThisReminder')}
												aria-label={t('reminders.change', { message: titleLine(reminder.message) })}
												aria-expanded={editing === reminder.id}
											>
												<Icon name="edit" />
											</button>
											<button
												type="button"
												onclick={() => (confirmingDelete = reminder.id)}
												class="icon-btn icon-btn-danger shrink-0"
												title={t('reminders.removeThisReminder')}
												aria-label={t('reminders.remove', { message: titleLine(reminder.message) })}
											>
												<Icon name="trash" />
											</button>
										</div>
									{/if}
								</div>

								<!--
								The same four questions, opened on the row itself.

								Behind a press rather than always drawn: a list of twenty
								reminders is a list, not twenty forms. What it must not do is
								move anything above it, which is why it grows downward inside
								its own row.
							-->
								<!--
								`reminder.id !== null` first, and it is the whole bug.

								A bill's date and a birthday are rows in this list with no
								reminder behind them yet, so their id is null — and `editing`
								starts as null too. `editing === reminder.id` was therefore
								`null === null` for every one of them, which is true: the page
								opened with an edit form under every derived row it could
								show. Nothing was being edited; they all just looked like it.
							-->
								{#if reminder.id !== null && editing === reminder.id}
									<form
										method="post"
										action="?/edit"
										use:enhance={() => {
											return async ({ result, update }) => {
												await update({ reset: false });
												if (result.type === 'success') {
													editing = null;
													alarmsChanged();
												}
											};
										}}
										class="mt-3 space-y-3 border-t border-gray-200 pt-3"
									>
										<input type="hidden" name="id" value={reminder.id} />
										<FormGrid>
											<Field label={t('reminders.day')} span={6} required>
												<input
													name="day"
													type="date"
													required
													min={data.clock.today}
													autocomplete="off"
													bind:value={editDay}
													onfocus={openPicker}
													onclick={openPicker}
													class="input"
												/>
											</Field>
											<Field
												label={t('reminders.time')}
												span={6}
												hint={t('reminders.emptyMeansAt', { at: dayStartSaid })}
											>
												<input
													name="time"
													type="time"
													autocomplete="off"
													bind:value={editTime}
													class="input"
												/>
											</Field>
											<Field label={t('reminders.whatToSay')} span={12} required>
												<MarkdownBox
													bind:element={editBox}
													bind:value={editSay}
													name="label"
													required
													rows={SAY_ROWS}
													preview="written"
												/>
												<PictureAttach target={editBox} />
												<RecordingAttach target={editBox} />
											</Field>
										</FormGrid>

										<ReminderWhyNot clock={data.clock} {since} day={editDay} time={editTime} />

										<div class="flex flex-wrap items-center gap-4">
											<label
												class="flex items-center gap-2 text-sm whitespace-nowrap text-gray-700"
												title={t('reminders.whetherThisOneMakesA')}
											>
												{t('reminders.sound')}
												<!--
												Three answers, because a row has three.

												A checkbox can only say yes or no, and the commonest state
												of a nudge before a block is neither: it says nothing and
												does whatever that kind of reminder is set to. Ticking a
												box would quietly turn that into an answer of its own.
											-->
												<select name="sound" bind:value={editSound} class="select w-36">
													<option value="kind">{t('reminders.followTheKind')}</option>
													<option value="on">{t('reminders.makeASound')}</option>
													<option value="off">{t('reminders.silent')}</option>
												</select>
											</label>
											<label
												class="flex items-center gap-2 text-sm whitespace-nowrap text-gray-700"
												title={t('reminders.whichSoundThisOnePlays')}
											>
												{t('reminders.which')}
												<select
													name="ringtoneId"
													bind:value={editTone}
													disabled={editSound !== 'on'}
													class="select w-40"
												>
													<option value="">{t('reminders.default')}</option>
													{#each data.ringtones as tone (tone.id)}
														<option value={String(tone.id)}>{tone.name}</option>
													{/each}
												</select>
											</label>
											<div class="ml-auto flex gap-2">
												<button type="button" onclick={() => (editing = null)} class="btn btn-sm">
													{t('ui.cancel')}
												</button>
												<button
													type="submit"
													disabled={hasBeen(editDay, editTime) || isTooSoon(editDay, editTime)}
													class="btn btn-primary btn-sm"
													title={hasBeen(editDay, editTime)
														? t('reminders.thatTimeHasAlreadyBeen2')
														: t('reminders.saveThisReminder')}
												>
													{t('ui.save')}
												</button>
											</div>
										</div>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<!--
		Reminders said once for many blocks: every block of this activity, this
		category or with this tag rings this long before. One group each, the
		way they are named everywhere else; each lead is a chip, and a target
		with several has several. See `services/reminder-rules.ts`.
	-->
			{#each RULE_GROUPS as group (group.kind)}
				{@const mine = data.rules.filter((rule) => rule.kind === group.kind)}
				{@const targets = [...new Set(mine.map((rule) => rule.targetId))]}
				<SettingGroup
					title={t(group.title)}
					description={t(group.hint)}
					dataTour={group.tour ?? ''}
				>
					{#each targets as targetId (targetId)}
						{@const rules = mine.filter((rule) => rule.targetId === targetId)}
						<div class="list-row" data-rule-target={rules[0].targetName}>
							<span class="list-row-main truncate text-sm text-gray-900">{rules[0].targetName}</span
							>
							<div class="flex flex-wrap items-center justify-end gap-1">
								{#each rules as rule (rule.id)}
									<form method="post" action="?/removeRule" use:enhance>
										<input type="hidden" name="id" value={rule.id} />
										<span class="chip">
											{leadLabel(t, rule.leadMinutes)}
											<button
												type="submit"
												class="-mr-1 ml-1"
												use:armed
												title={t('reminderRules.remove', {
													lead: leadLabel(t, rule.leadMinutes),
													name: rule.targetName
												})}
												aria-label={t('reminderRules.remove', {
													lead: leadLabel(t, rule.leadMinutes),
													name: rule.targetName
												})}><Icon name="close" size={12} /></button
											>
										</span>
									</form>
								{/each}
							</div>
						</div>
					{:else}
						<p class="px-4 py-3 text-sm text-gray-500">{t('reminderRules.noneYet')}</p>
					{/each}
					<form
						method="post"
						action="?/addRule"
						use:enhance
						class="controls-sm flex flex-wrap items-center gap-2 px-4 py-3"
						data-testid="add-rule-{group.kind}"
						onreset={() => (ruleTarget[group.kind] = '')}
					>
						<input type="hidden" name="kind" value={group.kind} />
						<!-- Typed at rather than scrolled, like a block's activity: "lg"
						     finds "learn guitar". Only what exists: a rule is not where
						     an activity is made. -->
						<PickOne
							name="targetId"
							small
							required
							class="w-48 max-w-full min-w-0"
							bind:value={ruleTarget[group.kind]}
							ariaLabel={t(group.title)}
							placeholder={t(group.choose)}
							options={data.ruleTargets[group.kind].map((target) => ({
								value: String(target.id),
								label: target.name
							}))}
						/>
						<LeadBox name="leadMinutes" value={60} label={t('reminderRules.howLongBefore')} />
						<span class="text-sm text-gray-600">{t('reminderRules.before')}</span>
						<button
							type="submit"
							class="icon-btn"
							title={t('reminderRules.add')}
							aria-label={t('reminderRules.add')}><Icon name="plus" /></button
						>
					</form>
				</SettingGroup>
			{/each}

			<!--
		Which kinds are worth hearing.

		Silent unless asked, for every kind: an alarm probably is worth a noise
		and a birthday probably is not, and that is a judgement nobody else can
		make for you.
	-->
			<SettingGroup
				title={t('reminders.whatMakesASound')}
				description={t('reminders.everythingShowsOnlyTheseAre')}
				dataTour="reminder-sounds"
			>
				<!--
				A kind, whether it makes a noise, and which noise.

				This was one wrapping row per kind — name, a checkbox, a fixed-width
				select and a Save button — and on a phone it wrapped into a name with
				a checkbox stranded at the far right, then a select and a Save button
				starting from the far left. Four controls on two ragged lines, none
				of them lining up with the row above or below.

				Now it is a grid: the name and its switch on the first line, the
				sound it makes on the second, and every row's columns land in the
				same place. On a wide screen the two lines become one.

				And no Save. The switch and the select each submit themselves, the
				way every other setting in this app does — a row of controls with a
				button you also have to remember to press is a row people leave
				half-set. See `settings/preferences`.
			-->
				{#each data.sounds as choice (choice.kind)}
					<div class="px-4 py-3">
						<form
							method="post"
							action="?/setSound"
							use:enhance
							class="controls-sm grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 sm:grid-cols-[1fr_14rem_auto]"
						>
							<input type="hidden" name="kind" value={choice.kind} />

							<span class="flex min-w-0 items-center gap-2 text-sm text-gray-900">
								<span class="shrink-0 text-gray-500">
									<Icon name={kindOf(choice.kind).icon} size={14} />
								</span>
								<span class="truncate">{t(kindOf(choice.kind).label)}</span>
							</span>

							<!--
								The switch sits last on a wide row and first-line-right on a
								phone, which is why it is ordered rather than placed: it is
								the answer to the question the name asks, so it stays beside
								the name at every width.
							-->
							<input
								type="checkbox"
								name="audible"
								value="on"
								class="toggle justify-self-end sm:order-last"
								checked={choice.audible}
								aria-label={t('reminders.sound')}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							/>

							<select
								name="ringtoneId"
								class="select col-span-2 w-full sm:col-span-1"
								aria-label={t('reminders.whatMakesASound')}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							>
								<option value="" selected={choice.ringtoneId === null}>
									{t('reminders.default')}
								</option>
								{#each data.ringtones as tone (tone.id)}
									<option value={tone.id} selected={choice.ringtoneId === tone.id}
										>{tone.name}</option
									>
								{/each}
							</select>
						</form>
					</div>
				{/each}
			</SettingGroup>

			<!-- The sounds themselves. -->
			<SettingGroup
				title={t('reminders.yourSounds')}
				description={t('reminders.upToRingtonesKbEach', {
					ringtones: data.limits.ringtones,
					kilobytes: data.limits.kilobytes
				})}
			>
				{#each data.ringtones as tone (tone.id)}
					<div class="list-row">
						<span class="list-row-main truncate text-sm text-gray-900">{tone.name}</span>
						<span class="tabular shrink-0 text-xs text-gray-500"
							>{t('reminders.kb', { bytes: Math.round(tone.bytes / 1024) })}</span
						>
						<div class="list-row-actions">
							<button
								type="button"
								onclick={() => preview(`/api/ringtones/${tone.id}`)}
								class="icon-btn"
								title={t('reminders.hearIt')}
								aria-label={t('reminders.hear', { name: tone.name })}
							>
								<Icon name="play" />
							</button>
							<form method="post" action="?/removeSound" use:enhance>
								<input type="hidden" name="id" value={tone.id} />
								<button
									type="submit"
									class="icon-btn icon-btn-danger"
									title={t('ui.remove')}
									aria-label={t('reminders.remove2', { name: tone.name })}
									use:armed
								>
									<Icon name="trash" />
								</button>
							</form>
						</div>
					</div>
				{/each}
				<!--
				Adding one: a name, then the file. Choosing the file is the submit —
				a second button to press after picking one is a step nobody needs —
				so the name comes first, where it is typed before the picker opens.

				Extensions, not MIME types, in `accept`: `audio/mpeg` makes a phone
				browser offer the microphone, and Firefox on Android asks to record
				before it will show a file picker. The server checks the type either
				way; this only decides what the picker offers.
			-->
				<SettingRow label={t('reminders.aSoundFile')} hint={t('reminders.leaveTheNameEmptyAnd')}>
					{#snippet control()}
						<form
							method="post"
							action="?/addSound"
							enctype="multipart/form-data"
							use:enhance
							class="controls-sm flex flex-wrap items-center justify-end gap-2"
						>
							<OneLine
								name="label"
								placeholder={t('reminders.nameOptional')}
								ariaLabel={t('reminders.callIt')}
								class="input input-sm w-44"
							/>
							<label class="btn btn-sm cursor-pointer">
								<Icon name="plus" />
								{t('reminders.chooseAFile')}
								<input
									name="sound"
									type="file"
									accept=".mp3,.ogg,.wav"
									required
									class="sr-only"
									onchange={(e) => (e.currentTarget as HTMLInputElement).form?.requestSubmit()}
								/>
							</label>
						</form>
					{/snippet}
				</SettingRow>
			</SettingGroup>
		</RoomSurface>
	</div>
</TabbedRoom>
