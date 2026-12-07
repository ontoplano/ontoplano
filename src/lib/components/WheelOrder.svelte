<script lang="ts">
	/**
	 * The wheel as a small picture: which number sits where, in your colours.
	 *
	 * The menu settings explained this in a paragraph — bottom right, then
	 * anti-clockwise — and a paragraph about a shape is the long way round. The
	 * geometry is `$lib/radial`'s, the same arithmetic the real wheel draws
	 * with, so the picture cannot drift from the thing it pictures.
	 */
	import { wedgeCentre, wedgeEdges, wedgeStep } from '$lib/radial';

	let {
		/** The rooms on the wheel, in order: the first is wedge one. */
		colors,
		label
	}: { colors: readonly string[]; label: string } = $props();

	/** Drawn in a 100-unit box; the size on screen is the CSS's. */
	const OUTER = 46;
	const INNER = 17;
	const NUMBER_AT = (OUTER + INNER) / 2;

	const at = (r: number, a: number) =>
		`${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`;

	function wedge(i: number): string {
		const { from, to } = wedgeEdges(i, colors.length);
		const big = wedgeStep(colors.length) > Math.PI ? 1 : 0;
		return [
			`M ${at(INNER, from)}`,
			`L ${at(OUTER, from)}`,
			`A ${OUTER} ${OUTER} 0 ${big} 0 ${at(OUTER, to)}`,
			`L ${at(INNER, to)}`,
			`A ${INNER} ${INNER} 0 ${big} 1 ${at(INNER, from)}`,
			'Z'
		].join(' ');
	}

	function numberAt(i: number) {
		const a = wedgeCentre(i, colors.length);
		return { x: NUMBER_AT * Math.cos(a), y: NUMBER_AT * Math.sin(a) };
	}

	/* The way round, as an arrow inside the hole: from the first wedge onwards. */
	const SWEEP_R = INNER - 5;
	const sweepFrom = $derived(wedgeCentre(0, colors.length));
	const sweepTo = $derived(sweepFrom - Math.min(wedgeStep(colors.length), Math.PI / 2));
</script>

<svg viewBox="-50 -50 100 100" role="img" aria-label={label} class="wheel-order">
	{#each colors as color, i (i)}
		{@const n = numberAt(i)}
		<path d={wedge(i)} class="wedge" style="--pill: {color}" />
		<text x={n.x} y={n.y} class="number" style="--pill: {color}">{i + 1}</text>
	{/each}
	<path
		d="M {at(SWEEP_R, sweepFrom)} A {SWEEP_R} {SWEEP_R} 0 0 0 {at(SWEEP_R, sweepTo)}"
		class="sweep"
	/>
	<path
		d="M {at(SWEEP_R - 3, sweepTo + 0.25)} L {at(SWEEP_R, sweepTo)} L {at(
			SWEEP_R + 3,
			sweepTo + 0.25
		)}"
		class="sweep"
	/>
</svg>

<style>
	.wheel-order {
		flex: none;
		width: 7rem;
		height: 7rem;
	}

	.wedge {
		fill: var(--pill);
		stroke: var(--color-white);
		stroke-width: 1;
	}

	/* The ink `.pill-soft` computes for a face of this colour, as a fill. */
	.number {
		fill: var(--color-white);
		font-size: 9px;
		font-weight: 700;
		text-anchor: middle;
		dominant-baseline: central;
	}

	@supports (color: oklch(from white l c h)) {
		.number {
			fill: oklch(from var(--pill) clamp(0.16, (0.62 - l) * 100, 0.97) calc(c * 0.5) h);
		}
	}

	.sweep {
		fill: none;
		stroke: var(--color-gray-500);
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
