<script lang="ts">
	import { enhance } from '$lib/enhance';
	import { alarmsChanged } from '$lib/alarms';
	import CaptureForm from '$lib/components/CaptureForm.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import { notify } from '$lib/notify.svelte';
	import { say } from '$lib/said.svelte';
	import { editUrl } from '$lib/open-from-url.svelte';
	import { discardForm, keptForm } from '$lib/kept-form';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { Capture } from '$lib/capture';
	import { useT } from '$lib/i18n';

	const t = useT();

	/**
	 * Writing one thing down, wherever the press came from.
	 *
	 * There were two copies of this — the dashboard's row of tiles and the
	 * capture pie each had their own dialog, their own form and their own
	 * `enhance`, differing in a Cancel button one of them had. Two copies is
	 * two answers to what happens when a capture fails, which is how the pie
	 * came to have none at all.
	 *
	 * ## It says where the thing went
	 *
	 * Capture exists so you can write something down without going to the room
	 * it belongs in — so the dialog closing is the only thing that happens, and
	 * on the screen you are looking at nothing changed. That reads as nothing
	 * having happened. The receipt names the room and quotes the thing, because
	 * "saved" leaves somebody to go and check, and going to check is the work
	 * capture was avoiding.
	 *
	 * ## And closing it is not throwing it away
	 *
	 * Somebody half-way through a task closes the dialog to look at something
	 * and comes back to write the rest. Escape, the backdrop or the back arrow
	 * keep what was typed, one draft per kind, and say so; opening the same
	 * kind again puts it back (`$lib/kept-form`). Cancel and a save are the
	 * two ways of saying it is finished with, and both let it go.
	 */
	let {
		capture,
		/** A failure the page already knows about, from a non-JS submit. */
		error = null,
		/** The notebook the form starts in, where the kind has one. */
		notebookId = null,
		onclose
	}: {
		capture: Capture | null;
		error?: string | null;
		notebookId?: number | null;
		onclose: () => void;
	} = $props();

	/**
	 * How much of what was written the receipt quotes.
	 *
	 * Long enough to recognise the thing, short enough that a pasted paragraph
	 * does not become the interface. An idea is a textarea; people paste into
	 * it.
	 */
	const QUOTED = 60;

	/** One draft per kind of thing: a half-written task does not turn up in an idea. */
	const draftKey = (which: Capture) => `capture:${which.key}`;

	function cancel() {
		if (capture) discardForm(draftKey(capture));
		onclose();
	}

	/** The thing itself, out of the field the capture says carries it. */
	function wrote(form: HTMLFormElement, which: Capture): string {
		const field = form.elements.namedItem(which.lead);
		const said =
			field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : '';
		const text = said.trim().replace(/\s+/g, ' ');
		return text.length > QUOTED ? `${text.slice(0, QUOTED).trimEnd()}…` : text;
	}

	/** The notebook the form starts in, as the form found it among the choices. */
	let startsIn = $state<{ id: number; title: string; pictureId: number | null } | null>(null);
</script>

<!--
	"New task @ [picture] Kitchen": where it will land, when the wheel or the
	page has already chosen a notebook. In the capture's own colour, so it is
	noticed before the save rather than after.
-->
{#snippet filedIn()}
	{#if startsIn && capture}
		<span class="flex min-w-0 items-center gap-1.5 text-sm text-gray-500">
			<span aria-hidden="true">@</span>
			<span
				class="pill-soft capture-notebook"
				style="--pill: {capture.color}"
				title={t('capture.filedIn', { notebook: startsIn.title })}
			>
				{#if startsIn.pictureId}
					<img src="/media/{startsIn.pictureId}" alt="" class="size-4 shrink-0 object-cover" />
				{:else}
					<Icon name="notebook" />
				{/if}
				<span class="truncate">{startsIn.title}</span>
			</span>
		</span>
	{/if}
{/snippet}

<Modal
	open={capture !== null}
	{onclose}
	title={capture ? t(capture.title) : ''}
	{error}
	titleAfter={startsIn && capture ? filedIn : undefined}
>
	{#if capture}
		{@const which = capture}
		<form
			id="capture-form"
			method="post"
			action={which.action}
			use:keptForm={{ key: draftKey(which), onkept: () => say(t('captureDialog.savedAsDraft')) }}
			use:enhance={({ formElement }) => {
				// Read before the submit: `update()` may reset the form, and on a
				// failure the fields are the only place the thing still exists.
				const said = wrote(formElement, which);
				return async ({ update, result }) => {
					/*
					 * `reset: false`, because this form is about to disappear.
					 *
					 * `update()` empties the form element before the dialog closes,
					 * and on a phone the round trip is long enough to watch it
					 * happen: every field blanks, and then the screen closes over
					 * the empty form it just made. The form is destroyed on close,
					 * so nothing wanted the reset — and on a failure it has to keep
					 * what was typed rather than throw it away.
					 */
					await update({ reset: false });
					if (result.type === 'success') {
						// Booked with the phone now rather than whenever the app next
						// happens to be reopened — the same as the reminders page.
						if (which.key === 'reminder') alarmsChanged();
						/*
						 * The receipt, and a way into the thing it is about.
						 *
						 * Capture writes into a room you are not looking at, so
						 * "Added to your to-dos" left somebody to go and find the row
						 * again to say anything more about it — and on a phone, where
						 * most quick adds happen, that is the difference between a
						 * line and the thing written properly. `say` rather than
						 * `notify` because only one of them carries a button.
						 *
						 * A failure still goes to `notify`: an error has to wait to be
						 * dismissed rather than leave on a timer.
						 */
						const saved = result.data as { id?: unknown; blockDate?: unknown } | undefined;
						const made = Number(saved?.id ?? 0);
						const blockDate = typeof saved?.blockDate === 'string' ? saved.blockDate : null;
						const receipt = said
							? t('capture.addedToWithContent', {
									into: blockDate ? t('capture.planDestination') : which.into,
									content: said
								})
							: t('capture.addedTo', {
									into: blockDate ? t('capture.planDestination') : which.into
								});

						if (blockDate)
							say(receipt, {
								label: t('app.plan'),
								// The query picks the block's day after resolving the route.
								// eslint-disable-next-line svelte/no-navigation-without-resolve
								run: () => goto(`${resolve('/calendar/calendar')}?from=${blockDate}`)
							});
						else if (made > 0)
							say(receipt, {
								label: t('ui.edit'),
								// Already a room this app owns; `editUrl` only puts the id on
								// the end of it. See `$lib/open-from-url`.
								// eslint-disable-next-line svelte/no-navigation-without-resolve
								run: () => goto(editUrl(which.room, made))
							});
						else say(receipt);
						discardForm(draftKey(which));
						onclose();
						return;
					}
					/*
					 * And a failure says so out here as well as in the dialog.
					 *
					 * The dialog stays open holding what was typed, which is right;
					 * but the pie's copy of this had no error banner at all, so a
					 * refused capture looked like a dialog that had simply ignored
					 * the button.
					 */
					if (result.type === 'failure') {
						const said = (result.data as { message?: unknown } | undefined)?.message;
						notify.error(typeof said === 'string' ? said : t('captureDialog.notWrittenDown'));
					}
				};
			}}
		>
			<CaptureForm capture={which} {notebookId} bind:startsIn />
		</form>
	{/if}

	{#snippet footer()}
		<button type="button" class="btn" onclick={cancel}>{t('ui.cancel')}</button>
		<button type="submit" form="capture-form" class="btn btn-primary">
			<Icon name="plus" />
			{t('ui.save')}
		</button>
	{/snippet}
</Modal>

<style>
	.capture-notebook {
		display: inline-flex;
		align-items: center;
		min-width: 0;
		white-space: nowrap;
		gap: 0.375rem;
		padding: 0.0625rem 0.375rem 0.0625rem 0.125rem;
		font-size: 0.75rem;
		font-weight: 500;
	}
</style>
