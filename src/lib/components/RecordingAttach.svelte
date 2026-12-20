<script lang="ts">
	import EmptyState from '$lib/components/EmptyState.svelte';
	import AudioPlayer from '$lib/components/AudioPlayer.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import Recorder from '$lib/components/Recorder.svelte';
	import { postRecording, type RecordingDraft } from '$lib/recording-upload';
	import { ACCOUNT_AUDIOS, AUDIO_KILOBYTES } from '$lib/services/media-limits';
	import { audioMarkdown } from '$lib/audio-markdown';
	import { invalidateAll } from '$app/navigation';
	import { useT } from '$lib/i18n';
	import Banner from '$lib/components/Banner.svelte';

	/**
	 * Put a recording into whatever is being written.
	 *
	 * The same bargain `PictureAttach` makes beside it: the thing lives in the
	 * account's media, and the text carries a link to it. Two ways in, because
	 * both are ordinary — say something now, or reach for one you already made.
	 */
	const t = useT();

	let { target }: { target?: HTMLTextAreaElement } = $props();

	type Held = { id: number; name: string; seconds: number | null };

	let recording = $state(false);
	/** Whether the microphone was actually given, so the strip can hold back. */
	let started = $state(false);
	let choosing = $state(false);
	let held = $state<Held[]>([]);
	let trouble = $state('');

	/** Insert at the cursor, on a line of its own. The same rule a picture has. */
	function write(text: string) {
		if (!target) return;
		const start = target.selectionStart ?? target.value.length;
		const end = target.selectionEnd ?? start;
		const before = target.value.slice(0, start);
		const lead = before === '' || before.endsWith('\n') ? '' : '\n';
		target.value = before + lead + text + '\n' + target.value.slice(end);
		const to = start + lead.length + text.length + 1;
		target.setSelectionRange(to, to);
		// Nothing is watching this element's value, and nothing autogrows it
		// either, so both are told.
		target.dispatchEvent(new Event('input', { bubbles: true }));
		target.focus();
	}

	async function keep(draft: RecordingDraft) {
		const kept = await postRecording(draft);
		write(audioMarkdown(kept.id, kept.name));
		recording = false;
		// The recordings list may be behind this form; it should not have to be
		// reloaded by hand to show what was just made.
		await invalidateAll();
	}

	async function openChooser() {
		trouble = '';
		choosing = true;
		const answer = await fetch('/api/recordings');
		if (!answer.ok) {
			trouble = t('attach.noneYet');
			return;
		}
		const reply = (await answer.json()) as { recordings?: Held[] };
		held = reply.recordings ?? [];
	}

	function attach(one: Held) {
		write(audioMarkdown(one.id, one.name));
		choosing = false;
	}
</script>

<!-- Inline, so it stands on the same line as the picture button beside it. -->
<div class="mt-1 inline-flex items-center gap-1 align-middle">
	<button
		type="button"
		class="icon-btn"
		title={t('attach.recordOne')}
		aria-label={t('attach.recordOne')}
		onclick={() => {
			// The button is already the answer; the recorder starts on the way in.
			started = false;
			recording = true;
		}}
	>
		<Icon name="mic" />
	</button>
	<button
		type="button"
		class="icon-btn"
		title={t('attach.chooseOne')}
		aria-label={t('attach.chooseOne')}
		onclick={openChooser}
	>
		<Icon name="sound" />
	</button>
</div>

<!-- The same strip the wheel raises, and for the same reason: pressing
     Record inside a screen you opened by pressing Record asks nothing. -->
{#if recording}
	<div
		class="recorder-stage {started ? '' : 'invisible'}"
		role="group"
		aria-label={t('attach.recording')}
	>
		<div>
			<Recorder
				autostart
				kilobytes={AUDIO_KILOBYTES}
				atMost={ACCOUNT_AUDIOS}
				onsave={keep}
				onstarted={() => (started = true)}
				onfail={() => (recording = false)}
				ondone={() => (recording = false)}
			/>
		</div>
	</div>
{/if}

<Modal open={choosing} title={t('attach.chooseOne')} onclose={() => (choosing = false)}>
	{#if trouble}
		<Banner kind="error" message={trouble} />
	{:else if held.length === 0}
		<EmptyState compact icon="sound" title={t('attach.noneYet')} />
	{:else}
		<ul class="divide-y divide-gray-200">
			{#each held as one (one.id)}
				<li class="flex items-center gap-3 py-2">
					<span class="min-w-0 flex-1 truncate text-sm text-gray-900">{one.name}</span>
					<AudioPlayer
						src="/media/audio/{one.id}"
						label={one.name}
						seconds={one.seconds}
						class="w-44"
					/>
					<button type="button" class="btn btn-sm btn-primary" onclick={() => attach(one)}>
						{t('attach.attach')}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Modal>
