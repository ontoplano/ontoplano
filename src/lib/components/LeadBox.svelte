<script lang="ts">
	/**
	 * How long before, typed as a number and a unit: 30 minutes, 4.5 hours, 3 days.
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

	/*
	 * Its defaults are what it shows.
	 *
	 * A form answered in place resets itself after the save (`$lib/enhance`),
	 * and a reset puts each control back to its default — which was the
	 * number and unit it mounted with, while the box went on holding the
	 * unit typed since. The screen said minutes and the next save was hours:
	 * a 270-minute reminder came back as 270 hours. Keeping the defaults in
	 * step makes a reset land on what is on screen, which is what is saved.
	 */
	let box = $state<HTMLInputElement>();
	let pick = $state<HTMLSelectElement>();
	$effect(() => {
		if (box) box.defaultValue = String(amount);
	});
	$effect(() => {
		if (pick) for (const option of pick.options) option.defaultSelected = option.value === unit;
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
	<!-- `step="any"`: 4.5 hours is a lead like any other, kept to the minute. -->
	<input
		bind:this={box}
		type="number"
		inputmode="decimal"
		min="0"
		step="any"
		class="input input-sm w-20"
		value={amount}
		oninput={(e) => {
			// From the event: a handler runs before a binding has caught up.
			// Half-typed ("4.") reads as nothing; wait for the rest of it.
			const typed = e.currentTarget.valueAsNumber;
			if (Number.isNaN(typed) && e.currentTarget.value !== '') return;
			amount = Number.isNaN(typed) ? 0 : typed;
			changed();
		}}
		aria-label={label}
		autocomplete="off"
	/>
	<select
		bind:this={pick}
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
