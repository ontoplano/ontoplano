<script lang="ts">
	/**
	 * How long something takes: the number in minutes, with steps either side.
	 *
	 * Typing 90 into a box is fine at a desk and a chore on a phone, where the
	 * usual change is "a quarter of an hour more" or "an hour less". So the
	 * number stays a field — any length is still one typed number away — and
	 * the four presses around it cover the common moves without the keyboard.
	 *
	 * It posts as one plain field, `name`, like the `NumberBox` it wraps: the
	 * steps are `type="button"` and only change what the field holds.
	 */
	import NumberBox from '$lib/components/NumberBox.svelte';
	import { useT } from '$lib/i18n';
	import type { HTMLInputAttributes } from 'svelte/elements';

	const MINUTES_PER_HOUR = 60;
	/** The small step, and the large one. */
	const SMALL_STEP = 15;
	const LARGE_STEP = MINUTES_PER_HOUR;

	let {
		value = $bindable(),
		min = SMALL_STEP,
		max,
		step = SMALL_STEP,
		disabled = false,
		class: extra = '',
		...rest
	}: Omit<HTMLInputAttributes, 'min' | 'max' | 'step'> & {
		value?: number | string | null;
		min?: number | string;
		max?: number | string;
		step?: number | string;
		class?: string;
	} = $props();

	const t = useT();

	const floor = $derived(Number(min) || 0);
	const ceiling = $derived(max === undefined ? Infinity : Number(max));
	const current = $derived(Number(value) || 0);

	function amount(minutes: number): string {
		return minutes >= MINUTES_PER_HOUR
			? t('home.hoursShort', { hours: minutes / MINUTES_PER_HOUR })
			: t('home.minutesShort', { minutes });
	}

	function nudge(by: number) {
		value = Math.min(ceiling, Math.max(floor, current + by));
	}
</script>

{#snippet press(by: number)}
	{@const label = t(by < 0 ? 'durationBox.shorter' : 'durationBox.longer', {
		amount: amount(Math.abs(by))
	})}
	<button
		type="button"
		class="duration-step tabular"
		title={label}
		aria-label={label}
		disabled={disabled || (by < 0 ? current <= floor : current >= ceiling)}
		onclick={() => nudge(by)}
	>
		{by < 0 ? '−' : '+'}{Math.abs(by) >= LARGE_STEP
			? amount(Math.abs(by)).replace(/\s/g, '')
			: Math.abs(by)}
	</button>
{/snippet}

<span class="duration-wrap {extra}">
	<span class="duration-box">
		{@render press(-LARGE_STEP)}
		{@render press(-SMALL_STEP)}
		<NumberBox
			bind:value
			{min}
			{max}
			{step}
			{disabled}
			inputmode="numeric"
			class="duration-number"
			{...rest}
		/>
		{@render press(SMALL_STEP)}
		{@render press(LARGE_STEP)}
	</span>
</span>

<style>
	/* The box decides its shape from its own width, not the screen's. */
	.duration-wrap {
		display: block;
		container-type: inline-size;
	}

	.duration-box {
		display: flex;
		align-items: stretch;
		gap: 0.25rem;
		white-space: nowrap;
	}

	.duration-box :global(.duration-number) {
		flex: 1 1 3.5rem;
		min-width: 3.5rem;
	}

	.duration-box :global(.duration-number input) {
		text-align: center;
	}

	/*
	 * The same box as the field beside it, so the five read as one control.
	 * Narrow on purpose: four of them stand round one number.
	 */
	.duration-step {
		flex: 0 0 auto;
		min-width: 2.25rem;
		padding: 0 0.375rem;
		border: 1px solid var(--color-gray-300);
		background: var(--color-white);
		color: var(--color-gray-700);
		font-family: var(--font-mono);
		font-size: 0.75rem;
		transition: background-color 120ms;
	}

	.duration-step:hover:not(:disabled) {
		background: var(--color-gray-100);
		color: var(--color-gray-900);
	}

	.duration-step:disabled {
		opacity: 0.4;
	}

	/*
	 * Too narrow for five abreast — a third of a desktop dialog — the steps
	 * stand in pairs either side of the number, the hour over the quarter, so
	 * the control stays one field tall and inside its column.
	 */
	@container (max-width: 15rem) {
		.duration-box {
			display: grid;
			grid-template-columns: auto 1fr auto;
			grid-template-rows: 1fr 1fr;
			gap: 0.125rem 0.25rem;
		}

		.duration-box :global(.duration-number) {
			grid-column: 2;
			grid-row: 1 / span 2;
			min-width: 0;
		}

		.duration-box :global(.duration-number input) {
			height: 100%;
		}

		.duration-step {
			min-width: 2.25rem;
			padding: 0 0.25rem;
			font-size: 0.6875rem;
			line-height: 1;
		}

		.duration-step:nth-child(1) {
			grid-area: 1 / 1;
		}

		.duration-step:nth-child(2) {
			grid-area: 2 / 1;
		}

		.duration-step:nth-child(4) {
			grid-area: 2 / 3;
		}

		.duration-step:nth-child(5) {
			grid-area: 1 / 3;
		}
	}

	@media (pointer: coarse) {
		.duration-step {
			min-width: var(--control-touch);
		}
	}
</style>
