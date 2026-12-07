<script lang="ts">
	/**
	 * A colour, chosen: the browser's colour input dressed as a field.
	 *
	 * Left to itself the input is a grey-framed chip that matches nothing
	 * beside it, and every screen that offered a colour gave it a different
	 * height, width and border. This one wears the `.input` frame at the small
	 * control height, so it sits in a row of `input-sm` fields and `btn-sm`
	 * buttons as one of them, with the colour filling the frame.
	 *
	 * ## Pressing it opens the palette first
	 *
	 * The browser's picker forgets: on a phone it is eight preset squares and
	 * a "custom" page, so a colour tried and changed was gone. Pressing the
	 * well opens a small shelf instead — the last colours picked anywhere in
	 * the app, the ones given a name, and Custom for the browser's own picker
	 * (`$lib/colour-palette`). The input is still the field the form posts, and a
	 * choice from the shelf reaches it as the same `input` and `change` events
	 * the browser's picker would send, so no form has to know about any of it.
	 */
	import { tick } from 'svelte';
	import { armed } from '$lib/actions/armed';
	import Icon from '$lib/components/Icon.svelte';
	import { MAX_COLOUR_NAME_LENGTH } from '$lib/colour-palette';
	import {
		dropColour,
		keepColour,
		loadPalette,
		palette,
		rememberColour
	} from '$lib/colour-palette.svelte';
	import { phoneWidth } from '$lib/breakpoints.svelte';
	import { useT } from '$lib/i18n';

	const t = useT();

	let {
		name = undefined,
		value = $bindable(),
		label,
		onchange = undefined,
		class: klass = ''
	}: {
		name?: string;
		value?: string;
		/** What the colour is of — the field has no visible label of its own. */
		label: string;
		onchange?: (event: Event & { currentTarget: HTMLInputElement }) => void;
		class?: string;
	} = $props();

	/*
	 * Its default is the colour it shows.
	 *
	 * A form answered in place resets itself after the save (`$lib/enhance`),
	 * and a colour input's own default was never set — the value is bound as a
	 * property — so the reset painted the well black over the blue that had
	 * just been saved. Keeping the default in step makes a reset land on the
	 * colour on screen.
	 */
	let well = $state<HTMLInputElement>();
	$effect(() => {
		if (well && value) well.defaultValue = value;
	});

	/** Between the shelf and the edge of the screen, and between it and the well. */
	const GUTTER = 8;
	const GAP = 4;

	/** On a phone the shelf is a screen of its own, not a bubble beside the well. */
	const phone = phoneWidth();

	let shelf = $state<HTMLDivElement>();
	let open = $state(false);
	let where = $state({ left: 0, top: 0 });
	/** The named colour whose removal is waiting for its second press. */
	let arming = $state<string | null>(null);
	let naming = $state('');

	const current = $derived((value ?? well?.value ?? '').toLowerCase());
	const recent = $derived(palette.current.recent);
	const named = $derived(palette.current.named);
	const isNamed = $derived(named.some((n) => n.color === current));

	/** Below the well, or above it where there is more room, and never off the screen. */
	function place() {
		const box = well?.getBoundingClientRect();
		if (!box || !shelf || phone.current) return;
		const wide = shelf.offsetWidth;
		const high = shelf.offsetHeight;
		// The page's own width: `innerWidth` counts a scrollbar the shelf cannot sit under.
		const across = Math.min(document.documentElement.clientWidth, document.body.clientWidth);
		const left = Math.max(GUTTER, Math.min(box.left, across - GUTTER - wide));
		const below = window.innerHeight - box.bottom - GAP - GUTTER;
		const top = high > below && box.top > below ? box.top - GAP - high : box.bottom + GAP;
		where = { left, top: Math.max(GUTTER, top) };
	}

	async function show(event: MouseEvent) {
		// The browser's own picker is Custom, inside the shelf.
		event.preventDefault();
		loadPalette();
		arming = null;
		naming = named.find((n) => n.color === current)?.name ?? '';
		open = true;
		await tick();
		try {
			shelf?.showPopover?.();
		} catch {
			/* already open */
		}
		place();
	}

	function hide() {
		try {
			shelf?.hidePopover?.();
		} catch {
			/* already closed */
		}
	}

	/** The colour, into the field, as though the browser's picker had chosen it. */
	function choose(color: string) {
		if (!well) return;
		well.value = color;
		well.dispatchEvent(new Event('input', { bubbles: true }));
		well.dispatchEvent(new Event('change', { bubbles: true }));
		void rememberColour(color);
		hide();
		well.focus();
	}

	function keep(event: SubmitEvent) {
		event.preventDefault();
		const called = naming.trim();
		if (!called || !current) return;
		void keepColour(current, called);
	}

	function forget(color: string) {
		if (arming !== color) {
			arming = color;
			return;
		}
		arming = null;
		void dropColour(color);
	}

	$effect(() => {
		if (!open) return;
		const follow = () => place();
		window.addEventListener('scroll', follow, true);
		window.addEventListener('resize', follow);
		return () => {
			window.removeEventListener('scroll', follow, true);
			window.removeEventListener('resize', follow);
		};
	});
</script>

<input
	bind:this={well}
	type="color"
	{name}
	bind:value
	{onchange}
	onclick={show}
	aria-label={label}
	aria-haspopup="dialog"
	title={label}
	class="input input-sm color-well {klass}"
/>

{#if open}
	<div
		bind:this={shelf}
		popover="auto"
		ontoggle={(e) => {
			if (e.newState === 'closed') open = false;
		}}
		role="dialog"
		aria-label={label}
		class="overlay-face palette fixed m-0 border"
		class:shadow-overlay={!phone.current}
		class:palette-sheet={phone.current}
		style={phone.current ? undefined : `left: ${where.left}px; top: ${where.top}px`}
		data-testid="palette"
	>
		{#if phone.current}
			<header class="mb-4 flex items-center gap-3">
				<button
					type="button"
					class="icon-btn"
					onclick={hide}
					title={t('colourWell.back')}
					aria-label={t('colourWell.back')}
				>
					<Icon name="arrow-left" />
				</button>
				<h2 class="truncate text-base font-semibold">{label}</h2>
			</header>
		{/if}

		<p class="eyebrow mb-2 opacity-75">{t('colourWell.recent')}</p>
		<div class="palette-swatches">
			{#each recent as color (color)}
				<button
					type="button"
					class="palette-swatch"
					class:chosen={color === current}
					style="--swatch: {color}"
					onclick={() => choose(color)}
					title={color}
					aria-label={color}
				></button>
			{:else}
				<span class="text-xs opacity-75">{t('colourWell.nothingYet')}</span>
			{/each}
		</div>

		{#if named.length}
			<p class="eyebrow mt-4 mb-2 opacity-75">{t('colourWell.kept')}</p>
			<ul class="space-y-1">
				{#each named as one (one.color)}
					<li class="flex items-center gap-2">
						<button
							type="button"
							class="palette-named flex min-w-0 flex-1 items-center gap-3 text-left text-sm"
							onclick={() => choose(one.color)}
						>
							<span
								class="palette-swatch"
								class:chosen={one.color === current}
								style="--swatch: {one.color}"
							></span>
							<span class="truncate">{one.name}</span>
						</button>
						{#if arming === one.color}
							<button
								type="button"
								class="btn btn-danger btn-sm"
								use:armed
								onclick={() => forget(one.color)}>{t('colourWell.remove')}</button
							>
						{:else}
							<button
								type="button"
								class="icon-btn"
								onclick={() => forget(one.color)}
								title={t('colourWell.forget', { name: one.name })}
								aria-label={t('colourWell.forget', { name: one.name })}
							>
								<Icon name="trash" />
							</button>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<!-- The name field is a box, and the button that keeps it is the same
		     box beside it: same height, same edge, same corners. -->
		<form class="palette-name mt-4 flex items-center gap-2" onsubmit={keep}>
			<span class="palette-swatch" style="--swatch: {current}"></span>
			<input
				class="input min-w-0 flex-1"
				bind:value={naming}
				maxlength={MAX_COLOUR_NAME_LENGTH}
				placeholder={t('colourWell.nameIt')}
				aria-label={t('colourWell.nameIt')}
			/>
			<button
				type="submit"
				class="btn shrink-0"
				disabled={!naming.trim() || (isNamed && named.some((n) => n.name === naming.trim()))}
				title={t('colourWell.keep')}
				aria-label={t('colourWell.keep')}
			>
				<Icon name="check" />
			</button>
		</form>

		<label
			class="palette-custom btn mt-4 min-h-(--palette-control) w-full cursor-pointer justify-center"
		>
			<Icon name="plus" />
			{t('colourWell.custom')}
			<input
				type="color"
				class="sr-only"
				value={current || '#000000'}
				onchange={(e) => choose(e.currentTarget.value)}
			/>
		</label>
	</div>
{/if}

<style>
	.color-well {
		flex: none;
		width: calc(var(--control-sm) * 1.5);
		height: var(--control-sm);
		min-height: var(--control-sm);
		padding: 0.1875rem;
		cursor: pointer;
	}

	.color-well::-webkit-color-swatch-wrapper {
		padding: 0;
	}

	.color-well::-webkit-color-swatch {
		border: none;
		border-radius: inherit;
	}

	.color-well::-moz-color-swatch {
		border: none;
		border-radius: inherit;
	}

	.palette {
		/* How big a colour is to press, and how far apart two of them sit. */
		--swatch-size: 2.25rem;
		--swatch-gap: 0.625rem;
		--palette-control: 2.25rem;

		width: min(18rem, calc(100vw - 1rem));
		padding: 1rem;
		inset: auto;
	}

	/*
	 * On a phone: the whole screen, top to bottom.
	 *
	 * A bubble beside the well left a row of thumb-sized colours squeezed
	 * into a third of the width, and a name field with no room for its own
	 * placeholder. As a screen it has the width for both, and Custom sits at
	 * the bottom under the thumb.
	 */
	.palette-sheet {
		--swatch-size: 3rem;
		--swatch-gap: 0.875rem;
		--palette-control: var(--control-touch);

		inset: 0;
		width: 100%;
		max-width: none;
		height: 100dvh;
		max-height: none;
		display: flex;
		flex-direction: column;
		border: 0;
		/* A screen has no corners of its own, in either style. */
		border-radius: 0;
		padding: calc(1rem + env(safe-area-inset-top)) 1rem calc(1rem + env(safe-area-inset-bottom));
		overflow-y: auto;
	}

	.palette-sheet .palette-custom {
		margin-top: auto;
	}

	/* The name field and its tick are one height, the field's own. */
	.palette-name > :is(input, button) {
		height: var(--palette-control);
		min-height: var(--palette-control);
	}
	.palette-name > button {
		width: var(--palette-control);
		padding: 0;
	}

	.palette-swatches {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--swatch-gap);
		min-height: var(--swatch-size);
	}

	.palette-swatch {
		width: var(--swatch-size);
		height: var(--swatch-size);
		flex: none;
		background-color: var(--swatch);
		/* The edge that keeps a black or white choice visible, as `Swatch` has. */
		box-shadow: 0 0 0 1px color-mix(in srgb, var(--color-gray-500) 45%, transparent);
		cursor: pointer;
		transition: transform 120ms;
	}

	.palette-named .palette-swatch,
	.palette-name .palette-swatch {
		width: calc(var(--swatch-size) * 0.75);
		height: calc(var(--swatch-size) * 0.75);
	}

	button.palette-swatch:hover,
	.palette-named:hover .palette-swatch {
		transform: scale(1.1);
	}

	/* Literal, like the face: an overlay is dark in either theme (`.overlay-face`). */
	.palette-swatch.chosen {
		outline: 2px solid #ffffff;
		outline-offset: 2px;
	}

	@media (prefers-reduced-motion: reduce) {
		.palette-swatch {
			transition: none;
		}
	}
</style>
