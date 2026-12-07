import { getUserSetting, setUserSetting } from './settings.js';
import { ValidationError } from './errors.js';
import { str } from './validate.js';
import { isHexColor } from '$lib/nav-order';
import {
	EMPTY_PALETTE,
	MAX_COLOUR_NAME_LENGTH,
	forgetColour,
	nameColour,
	parsePalette,
	remember,
	type Palette
} from '$lib/colour-palette';

/**
 * The colours this account has picked and named — see `$lib/colour-palette`.
 *
 * One settings row, so it goes wherever the account's settings go: export,
 * import and deletion already carry it.
 */
export const PALETTE_KEY = 'ui.colour-palette';

export function getPalette(userId: string): Palette {
	const raw = getUserSetting(userId, PALETTE_KEY);
	if (!raw) return { ...EMPTY_PALETTE };
	try {
		return parsePalette(JSON.parse(raw));
	} catch {
		// A row that is not a palette is one nobody can act on; none is the
		// answer that lets every colour well carry on working.
		return { ...EMPTY_PALETTE };
	}
}

function change(userId: string, next: (palette: Palette) => Palette): Palette {
	const palette = next(getPalette(userId));
	setUserSetting(userId, PALETTE_KEY, JSON.stringify(palette));
	return palette;
}

function colour(raw: unknown): string {
	if (!isHexColor(raw)) throw new ValidationError({ key: 'errors.palette.notAColour' });
	return raw;
}

/** A colour was picked somewhere. */
export function rememberColour(userId: string, raw: unknown): Palette {
	const color = colour(raw);
	return change(userId, (p) => remember(p, color));
}

/** Keep a colour under a name, until it is removed. */
export function keepColour(userId: string, raw: unknown, rawName: unknown): Palette {
	const color = colour(raw);
	const name = str(rawName, 'name', { max: MAX_COLOUR_NAME_LENGTH }).trim();
	if (!name) throw new ValidationError({ key: 'errors.palette.aNameIsNeeded' });
	return change(userId, (p) => nameColour(p, color, name));
}

/** Stop keeping a colour. */
export function dropColour(userId: string, raw: unknown): Palette {
	const color = colour(raw);
	return change(userId, (p) => forgetColour(p, color));
}
