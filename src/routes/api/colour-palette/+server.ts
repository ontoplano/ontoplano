import type { IsolatedEvent } from '$lib/isolated/routes';
import { json } from '@sveltejs/kit';
import { dropColour, getPalette, keepColour, rememberColour } from '$lib/services/colour-palette';
import { EMPTY_PALETTE } from '$lib/colour-palette';
import { toActionFailure } from '$lib/http-errors';

/**
 * The colours this account has picked and named, and the three things done
 * to them.
 *
 * An endpoint rather than actions on each page, for the reason the saved
 * filters give: every colour well in the app wants this — the menu, tags,
 * categories, notes — and the alternative is the same handlers copied onto
 * every screen that has one.
 */
export const GET = async ({ locals }: IsolatedEvent) => {
	if (!locals.user) return json({ palette: EMPTY_PALETTE });
	return json({ palette: getPalette(locals.user.id) });
};

export const POST = async ({ locals, request }: IsolatedEvent) => {
	if (!locals.user) return json({ palette: EMPTY_PALETTE }, { status: 401 });

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') return json({ message: 'Nothing to do' }, { status: 400 });

	const { color, name, forget } = body as Record<string, unknown>;
	const userId = locals.user.id;
	try {
		const palette = forget
			? dropColour(userId, color)
			: name !== undefined
				? keepColour(userId, color, name)
				: rememberColour(userId, color);
		return json({ palette });
	} catch (e) {
		const failed = await toActionFailure(e);
		return json({ message: failed.data?.message ?? 'Not saved' }, { status: failed.status });
	}
};
