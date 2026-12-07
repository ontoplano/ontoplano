import {
	EMPTY_PALETTE,
	forgetColour,
	nameColour,
	remember,
	type Palette
} from '$lib/colour-palette';

/**
 * The account's palette, held once for every colour well on the page.
 *
 * Asked for the first time a well opens rather than with the layout: most
 * visits never pick a colour. Each change is drawn at once and then written;
 * the server's answer replaces it, so two tabs settle on what was stored.
 */
const PALETTE_URL = '/api/colour-palette';

let held = $state<Palette>({ ...EMPTY_PALETTE });
let asked = false;

export const palette = {
	get current(): Palette {
		return held;
	}
};

export function loadPalette(): void {
	if (asked) return;
	asked = true;
	fetch(PALETTE_URL)
		.then((res) => (res.ok ? res.json() : null))
		.then((got) => {
			if (got?.palette) held = got.palette;
		})
		.catch(() => {
			asked = false;
		});
}

async function send(body: Record<string, unknown>): Promise<void> {
	const res = await fetch(PALETTE_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	}).catch(() => null);
	const got = await res?.json().catch(() => null);
	if (res?.ok && got?.palette) held = got.palette;
}

/** A colour was picked: it joins the recent ones. */
export function rememberColour(color: string): Promise<void> {
	held = remember(held, color);
	return send({ color });
}

/** Keep a colour under a name. */
export function keepColour(color: string, name: string): Promise<void> {
	held = nameColour(held, color, name);
	return send({ color, name });
}

/** Stop keeping a colour. */
export function dropColour(color: string): Promise<void> {
	held = forgetColour(held, color);
	return send({ color, forget: true });
}
