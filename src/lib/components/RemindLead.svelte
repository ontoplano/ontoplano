<script lang="ts">
	/**
	 * How long before a block starts to be nudged about it.
	 *
	 * A reminder is a property of the thing being planned — "tell me ten
	 * minutes before gym" — said once where the block is, rather than as a
	 * clock reading on a page of its own. It is asked in two places now: the
	 * planner's own block form, and the dialog that puts a task on a day,
	 * which is the same act with the reminder left out.
	 *
	 * **Shown, not explained.** It used to be a number box, a unit, a row of
	 * chips that wrote into the box (one of them "Not at all"), an "Also:" line
	 * with a second box for the next one, and a sentence underneath saying how
	 * all of that worked. Now the chips *are* the reminders: a pressed chip
	 * rings, pressing it again takes it away, nothing pressed is no reminder.
	 * A lead the chips do not offer — 45 minutes for a commute — is typed into
	 * the small box at the end and joins the row as a pressed chip of its own.
	 *
	 * The form still receives what it always did: the shortest lead as `name`
	 * and, where the form keeps more than one, the others as `moreName`.
	 */
	import Field from '$lib/components/Field.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import LeadBox from '$lib/components/LeadBox.svelte';
	import { leadLabel as leadOf } from '$lib/reminder-lead';
	import { useT } from '$lib/i18n';
	import type { PlainKey } from '$lib/i18n/keys';

	const t = useT();

	let {
		value = $bindable(0),
		name = 'remindLeadMinutes',
		span = 12,
		hint = undefined,
		more = $bindable(undefined),
		moreName = 'moreLeads'
	}: {
		value?: number | string;
		name?: string;
		span?: 3 | 4 | 6 | 8 | 12;
		/** A line under the field, for a place that needs one. Most do not. */
		hint?: PlainKey;
		/**
		 * More leads beside the first, when the form can keep them — a block can
		 * ring a day before *and* ten minutes before. Left out, there is one.
		 */
		more?: number[];
		moreName?: string;
	} = $props();

	/** The few worth a chip: minutes, half an hour, an hour, a day, three days. */
	const OFFERED = [10, 30, 60, 1440, 4320];
	/** What the box for another lead starts on. */
	const DEFAULT_OTHER = 45;
	const leadLabel = (minutes: number) => leadOf(t, minutes);

	const first = $derived(Number(value) || 0);
	/** Every lead that rings, shortest first. */
	const chosen = $derived([first, ...(more ?? [])].filter((lead) => lead > 0));
	/** The offered ones and any other already chosen, in order. */
	const chips = $derived([...new Set([...OFFERED, ...chosen])].sort((a, b) => a - b));

	let other = $state(DEFAULT_OTHER);

	function keep(leads: number[]) {
		const sorted = [...new Set(leads)].filter((lead) => lead > 0).sort((a, b) => a - b);
		if (more === undefined) {
			// One lead only: the newest press is the one.
			value = leads.at(-1) ?? 0;
			return;
		}
		value = sorted[0] ?? 0;
		more = sorted.slice(1);
	}

	function toggle(lead: number) {
		if (chosen.includes(lead)) keep(chosen.filter((one) => one !== lead));
		else keep(more === undefined ? [lead] : [...chosen, lead]);
	}
</script>

<Field label={t('tasks.plan.remindMe')} {span} hint={hint ? t(hint) : undefined} group>
	<input type="hidden" {name} value={first} />
	{#if more}
		<!-- Says the list came with the form, so an empty one clears it. -->
		<input type="hidden" name="{moreName}Present" value="1" />
		{#each more as lead (lead)}
			<input type="hidden" name={moreName} value={lead} />
		{/each}
	{/if}
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="more-leads">
		<div class="flex flex-wrap gap-1">
			{#each chips as minutes (minutes)}
				<button
					type="button"
					class="chip"
					aria-pressed={chosen.includes(minutes)}
					onclick={() => toggle(minutes)}
				>
					{leadLabel(minutes)}
				</button>
			{/each}
		</div>
		<span class="inline-flex items-center gap-1">
			<LeadBox bind:value={other} label={t('remindLead.anotherLead')} />
			<button
				type="button"
				class="icon-btn"
				title={t('remindLead.addLead')}
				aria-label={t('remindLead.addLead')}
				disabled={other <= 0 || chosen.includes(other)}
				onclick={() => keep(more === undefined ? [other] : [...chosen, other])}
				><Icon name="plus" /></button
			>
		</span>
	</div>
</Field>
