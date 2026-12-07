import { isHexColor } from '$lib/nav-order';

/**
 * The colours somebody has used, so they can go back to one.
 *
 * Every colour in the app is chosen through the browser's own picker, and on a
 * phone that is a dialog with eight preset squares and a "custom" page — so a
 * colour tried and changed was gone, and getting the earlier one back meant
 * finding it again by eye. Two shelves fix that: the last few colours picked,
 * kept without being asked, and colours given a name, kept until removed.
 *
 * Pure, and shared: the server stores the result and the colour well shows it,
 * and both have to mean the same thing by "remember this one".
 */

/** How many recent colours are kept — one row of swatches. */
export const RECENT_COLOURS = 4;

/** How many named colours may be kept. A shelf, not a library. */
export const MAX_NAMED_COLOURS = 16;

/** As long as a colour's name may be. A label on a swatch, not a sentence. */
export const MAX_COLOUR_NAME_LENGTH = 24;

export type NamedColour = { name: string; color: string };
export type Palette = { recent: string[]; named: NamedColour[] };

export const EMPTY_PALETTE: Palette = { recent: [], named: [] };

/** Lower case, so `#AABBCC` and `#aabbcc` are one colour and not two swatches. */
const same = (color: string) => color.toLowerCase();

/** Whatever was stored, as a palette — anything not of the shape is dropped. */
export function parsePalette(raw: unknown): Palette {
	if (!raw || typeof raw !== 'object') return { recent: [], named: [] };
	const { recent, named } = raw as Record<string, unknown>;
	return {
		recent: (Array.isArray(recent) ? recent : [])
			.filter((one): one is string => isHexColor(one))
			.map(same)
			.slice(0, RECENT_COLOURS),
		named: (Array.isArray(named) ? named : [])
			.filter(
				(one): one is NamedColour =>
					!!one &&
					typeof one === 'object' &&
					typeof one.name === 'string' &&
					one.name.trim() !== '' &&
					isHexColor(one.color)
			)
			.map((one) => ({ name: one.name.slice(0, MAX_COLOUR_NAME_LENGTH), color: same(one.color) }))
			.slice(0, MAX_NAMED_COLOURS)
	};
}

/**
 * A colour was picked: it goes to the front of the recent ones.
 *
 * A named colour is already kept, so it is not spent on a recent place.
 */
export function remember(palette: Palette, color: string): Palette {
	if (!isHexColor(color)) return palette;
	const one = same(color);
	if (palette.named.some((n) => n.color === one)) return palette;
	return {
		...palette,
		recent: [one, ...palette.recent.filter((c) => c !== one)].slice(0, RECENT_COLOURS)
	};
}

/**
 * Keep this colour under this name.
 *
 * A name already used moves to the new colour, and a colour already named is
 * renamed — one swatch per colour and one colour per name, so the shelf never
 * shows two of the same thing. The colour leaves the recent row, being kept.
 */
export function nameColour(palette: Palette, color: string, name: string): Palette {
	const one = same(color);
	const called = name.trim().slice(0, MAX_COLOUR_NAME_LENGTH);
	if (!isHexColor(one) || !called) return palette;
	const others = palette.named.filter((n) => n.color !== one && n.name !== called);
	return {
		recent: palette.recent.filter((c) => c !== one),
		named: [...others, { name: called, color: one }].slice(-MAX_NAMED_COLOURS)
	};
}

/** Stop keeping this colour, named or recent. */
export function forgetColour(palette: Palette, color: string): Palette {
	const one = same(color);
	return {
		recent: palette.recent.filter((c) => c !== one),
		named: palette.named.filter((n) => n.color !== one)
	};
}
