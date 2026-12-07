/**
 * How the admin page's accounts are sorted, and which way round.
 *
 * Kept in the URL rather than in the browser, unlike a notebook's note order:
 * the list is cut at a limit, so the order decides *which* accounts are on it,
 * and only the server can answer that. Sorting the newest twenty-five by last
 * activity left out the old account that had used the app a minute ago.
 */
export const ACCOUNT_ORDERS = ['joined', 'active', 'email'] as const;
export type AccountOrder = (typeof ACCOUNT_ORDERS)[number];
export type AccountDirection = 'asc' | 'desc';

export const DEFAULT_ACCOUNT_ORDER: AccountOrder = 'joined';
export const DEFAULT_ACCOUNT_DIRECTION: AccountDirection = 'desc';

/** The query parameters the order travels in. */
export const ACCOUNT_ORDER_PARAM = 'order';
export const ACCOUNT_DIRECTION_PARAM = 'dir';

export function isAccountOrder(value: unknown): value is AccountOrder {
	return typeof value === 'string' && (ACCOUNT_ORDERS as readonly string[]).includes(value);
}

export function isAccountDirection(value: unknown): value is AccountDirection {
	return value === 'asc' || value === 'desc';
}
