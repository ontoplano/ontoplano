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
	 * **A list and a box, not one or the other.** The list is what anybody
	 * picks nine times out of ten, and hunting for "10" in a number field is
	 * worse than tapping it. But "the usual few" is a guess about somebody
	 * else's life — 45 minutes for a commute, three hours for a flight — so
	 * the list writes into the box rather than replacing it, and the box is
	 * what is submitted.
	 */
	import Field from '$lib/components/Field.svelte';
	import Icon from '$lib/components/Icon.svelte';
	import LeadBox from '$lib/components/LeadBox.svelte';
	import { useT } from '$lib/i18n';
	import type { PlainKey } from '$lib/i18n/keys';

	const t = useT();

	let {
		value = $bindable(0),
		name = 'remindLeadMinutes',
		span = 12,
		/** What the field is called; the planner says it applies to every occurrence. */
		hint = 'tasks.plan.minutesBeforeItStarts',
		/**
		 * More leads beside the first, when the form can keep them — a block can
		 * ring a day before *and* ten minutes before. Left out, there is one.
		 */
		more = $bindable(undefined),
		moreName = 'moreLeads'
	}: {
		value?: number | string;
		name?: string;
		span?: 3 | 4 | 6 | 8 | 12;
		hint?: PlainKey;
		more?: number[];
		moreName?: string;
	} = $props();

	/** The few worth a chip: nothing, minutes, half an hour, an hour, a day, three days. */
	const OFFERED = [0, 10, 30, 60, 1440, 4320];
	const DAY = 1440;

	function leadLabel(minutes: number): string {
		if (minutes === 0) return t('tasks.plan.notAtAll');
		if (minutes < 60) return t('tasks.plan.leadMinutes', { count: minutes });
		if (minutes === DAY) return t('tasks.plan.aDay');
		if (minutes % DAY === 0) return t('tasks.plan.leadDays', { count: minutes / DAY });
		return minutes % 60 === 0
			? t('tasks.plan.leadHours', { count: minutes / 60 })
			: t('tasks.plan.leadHoursMinutes', {
					hours: Math.floor(minutes / 60),
					minutes: minutes % 60
				});
	}

	const first = $derived(Number(value) || 0);
	/** The next one being typed, before it joins the list. */
	let adding = $state(60);

	function add() {
		if (!more || adding <= 0 || adding === first || more.includes(adding)) return;
		more = [...more, adding].sort((a, b) => a - b);
	}
</script>

<Field label={t('tasks.plan.remindMe')} {span} hint={t(hint)}>
	<div class="flex flex-wrap items-center gap-2">
		<LeadBox
			{name}
			bind:value={() => first, (next) => (value = next)}
			label={t('tasks.plan.minutesBeforeItStarts')}
		/>
		<div class="flex flex-wrap gap-1">
			{#each OFFERED as minutes (minutes)}
				<button
					type="button"
					class="chip"
					aria-pressed={first === minutes}
					onclick={() => (value = minutes)}
				>
					{leadLabel(minutes)}
				</button>
			{/each}
		</div>
	</div>
	{#if more}
		<!-- Each lead rings on its own; a day before and ten minutes before are two. -->
		<!-- Says the list came with the form, so an empty one clears it. -->
		<input type="hidden" name="{moreName}Present" value="1" />
		<div class="mt-2 flex flex-wrap items-center gap-2" data-testid="more-leads">
			<span class="text-xs text-gray-600">{t('remindLead.also')}</span>
			{#each more as lead (lead)}
				<input type="hidden" name={moreName} value={lead} />
				<span class="chip">
					{leadLabel(lead)}
					<button
						type="button"
						class="-mr-1 ml-1"
						title={t('remindLead.removeLead', { lead: leadLabel(lead) })}
						aria-label={t('remindLead.removeLead', { lead: leadLabel(lead) })}
						onclick={() => (more = more!.filter((one) => one !== lead))}
						><Icon name="close" size={12} /></button
					>
				</span>
			{/each}
			<LeadBox bind:value={adding} label={t('remindLead.anotherLead')} />
			<button
				type="button"
				class="icon-btn"
				title={t('remindLead.addLead')}
				aria-label={t('remindLead.addLead')}
				onclick={add}><Icon name="plus" /></button
			>
		</div>
	{/if}
</Field>
