<script lang="ts">
	/**
	 * How long before, typed as a number and a unit: 30 minutes, 2 hours, 3 days.
	 *
	 * A lead is stored in minutes, and "4320" is not how anybody says three
	 * days. The unit is a `<select>` because it is a field — it submits — and
	 * the minutes leave in a hidden input under `name`, so whatever reads the
	 * form reads what it always read. No months or years: days say those.
	 */
	import {
		LEAD_UNITS,
		leadMinutes,
		leadParts,
		MAX_LEAD_MINUTES,
		type LeadUnit
	} from '$lib/reminder-lead';
	import { useT } from '$lib/i18n';

	const t = useT();

	let {
		value = $bindable(0),
		name = undefined,
		label,
		class: klass = ''
	}: {
		/** In minutes. */
		value?: number;
		name?: string;
		label: string;
		class?: string;
	} = $props();

	/* What is on screen, kept apart from the minutes so typing "1" in days is not read back as "1440 minutes". */
	let amount = $state(leadParts(value).amount);
	let unit = $state<LeadUnit>(leadParts(value).unit);

	// Set from outside — a chip pressed beside it — the box shows it in its own best unit.
	$effect(() => {
		const outside = value;
		if (leadMinutes(amount, unit) !== outside) {
			const parts = leadParts(outside);
			amount = parts.amount;
			unit = parts.unit;
		}
	});

	function changed() {
		const next = leadMinutes(Number(amount) || 0, unit);
		value = Math.min(Math.max(0, next), MAX_LEAD_MINUTES);
	}

	const UNIT_LABELS = {
		minutes: 'leadBox.minutes',
		hours: 'leadBox.hours',
		days: 'leadBox.days'
	} as const;
</script>

{#if name}<input type="hidden" {name} {value} />{/if}
<span class="inline-flex items-center gap-1 {klass}">
	<input
		type="number"
		inputmode="numeric"
		min="0"
		step="1"
		class="input input-sm w-20"
		value={amount}
		oninput={(e) => {
			// From the event: a handler runs before a binding has caught up.
			amount = Number(e.currentTarget.value);
			changed();
		}}
		aria-label={label}
		autocomplete="off"
	/>
	<select
		class="select input-sm w-auto"
		value={unit}
		onchange={(e) => {
			unit = e.currentTarget.value as LeadUnit;
			changed();
		}}
		aria-label={label}
	>
		{#each LEAD_UNITS as one (one.key)}
			<option value={one.key}>{t(UNIT_LABELS[one.key])}</option>
		{/each}
	</select>
</span>
