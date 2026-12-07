import { and, asc, count, desc, eq, like, or, sql } from 'drizzle-orm';

import { db } from '$lib/db/index.js';
import { session, user } from '$lib/db/auth.schema.js';
import { auditEvents, subscriptions } from '$lib/db/schema.js';
import { ROLES, type Role } from '../../roles.js';
import {
	DEFAULT_ACCOUNT_DIRECTION,
	DEFAULT_ACCOUNT_ORDER,
	type AccountDirection,
	type AccountOrder
} from '../../account-order.js';
import { isInstanceOwner, isSelfHosted } from '../settings.js';
import { record } from '$lib/services/audit.js';
import { membersOf, resolvePlan, seatOwnerAccount, seatsFor, startTrial } from './subscriptions.js';
import { NotFoundError, ValidationError } from '$lib/services/errors.js';
import { str } from '$lib/services/validate.js';
import { deleteAccount } from './account.js';

/**
 * Administration: looking at somebody else's account.
 *
 * Two ways to be one. The instance owner is whoever installed it — the first
 * account, on a self-hosted box. Everybody else has to be given the role, and
 * the giving is itself an audited act.
 *
 * Not being an administrator is a 404 rather than a 403 (I3): a page you may
 * not see should not confirm that it exists.
 */

export { ROLES };
export type { Role };

export function isRole(value: unknown): value is Role {
	return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export type Account = {
	id: string;
	email: string;
	name: string;
	emailVerified: boolean;
	role: Role;
	createdAt: string;
	/** When it last used the app — see `$lib/server/activity`. Null for never since this was kept. */
	lastActiveAt: string | null;
	sessions: number;
	/** What they are entitled to right now, in the words the billing page uses. */
	plan: string;
	/**
	 * Whoever installed this instance, who is an administrator whatever the
	 * `role` column says. Worth marking, because demoting them would appear to
	 * work and change nothing.
	 */
	isOwner: boolean;
	/** Hosted instance, no plan history: the one case an admin may start a trial. */
	canGrantTrial?: boolean;
	/** Hosted instance with a plan: the operator may move its end date. */
	canEndPlan?: boolean;
	/** When that plan runs out, if a date is set. */
	planEndsAt?: string | null;
};

export function roleOf(userId: string): Role {
	const row = db.select({ role: user.role }).from(user).where(eq(user.id, userId)).get();
	return isRole(row?.role) ? row.role : 'member';
}

export function isAdmin(userId: string): boolean {
	return roleOf(userId) === 'admin' || isInstanceOwner(userId);
}

/**
 * Who may touch the deployment settings.
 *
 * Self-hosted: the owner, as always. Hosted: the administrators — the
 * instance page is where registration mode lives, and the person running
 * ontoplano.com flips that more often than anyone self-hosting does.
 */
export function canEditInstance(userId: string): boolean {
	if (isSelfHosted()) return isInstanceOwner(userId);
	return isAdmin(userId);
}

/** Throws the same thing a missing page would. */
export function requireAdmin(userId: string): void {
	if (!isAdmin(userId)) throw new NotFoundError('page');
}

/**
 * Whether this account should be an administrator by virtue of being first.
 *
 * Called at registration: an instance with nobody in it hands the first account
 * the keys, because otherwise there is nobody who can hand them to anyone.
 */
export function claimFirstAccount(userId: string): void {
	const existing = db.select({ id: user.id }).from(user).all();
	if (existing.length !== 1 || existing[0].id !== userId) return;

	db.update(user).set({ role: 'admin' }).where(eq(user.id, userId)).run();
	record(userId, 'role_changed', { detail: { to: 'admin', reason: 'first account' } });
}

/** How many accounts the admin page lists at once. */
export const ACCOUNT_LIST_LIMIT = 25;

export function searchAccounts(
	query: string,
	order: AccountOrder = DEFAULT_ACCOUNT_ORDER,
	direction: AccountDirection = DEFAULT_ACCOUNT_DIRECTION,
	limit = ACCOUNT_LIST_LIMIT
): Account[] {
	const trimmed = query.trim();
	const pattern = `%${trimmed.toLowerCase()}%`;

	const rows = db
		.select({
			id: user.id,
			email: user.email,
			name: user.name,
			emailVerified: user.emailVerified,
			role: user.role,
			createdAt: user.createdAt,
			lastActiveAt: user.lastActiveAt
		})
		.from(user)
		.where(
			trimmed
				? or(like(user.email, pattern), like(user.name, pattern))
				: // No query lists the newest, which is what an operator opening this
					// page usually wants to see.
					undefined
		)
		// Sorted here, before the limit, so the order decides which accounts are
		// listed and not only where the listed ones stand.
		.orderBy(...accountOrder(order, direction))
		.limit(limit)
		.all();
	return rows.map(asAccount);
}

function accountOrder(order: AccountOrder, direction: AccountDirection) {
	const by = direction === 'asc' ? asc : desc;
	switch (order) {
		case 'active':
			// SQLite sorts null lowest, so never active is the oldest of all.
			return [by(user.lastActiveAt), desc(user.createdAt)];
		case 'email':
			return [by(sql`${user.email} collate nocase`)];
		case 'joined':
			// Administrators first. They are the handful of accounts that can do
			// anything to the others, so "who has the keys" should be answerable
			// by looking at the top of the list rather than by reading all of it.
			return [sql`case when ${user.role} = 'admin' then 0 else 1 end`, by(user.createdAt)];
	}
}

/** A user row as the admin page reads it: what the list and the one share. */
function asAccount(row: {
	id: string;
	email: string;
	name: string;
	emailVerified: boolean;
	role: string | null;
	createdAt: Date | string;
	lastActiveAt: Date | null;
}): Account {
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		emailVerified: row.emailVerified,
		role: isRole(row.role) ? row.role : 'member',
		createdAt: new Date(row.createdAt).toISOString(),
		lastActiveAt: row.lastActiveAt ? row.lastActiveAt.toISOString() : null,
		sessions: sessionCount(row.id),
		plan: describePlan(row.id),
		isOwner: isInstanceOwner(row.id)
	};
}

export function accountById(id: string): Account {
	const row = db
		.select({
			id: user.id,
			email: user.email,
			name: user.name,
			emailVerified: user.emailVerified,
			role: user.role,
			createdAt: user.createdAt,
			lastActiveAt: user.lastActiveAt
		})
		.from(user)
		.where(eq(user.id, id))
		.get();

	if (!row) throw new NotFoundError('account');

	return {
		...asAccount(row),
		canGrantTrial: !isSelfHosted() && !hasPlanHistory(row.id),
		canEndPlan: !isSelfHosted() && hasPlanHistory(row.id),
		planEndsAt: planEndsAt(row.id)
	};
}

/**
 * Hand an account its trial, by an administrator's hand.
 *
 * For the account that predates billing: created while the instance ran as
 * self-hosted, so it has no subscription row, and the moment plans are
 * enforced it would freeze at "none". Only such accounts qualify — giving a
 * lapsed account another trial is a discount, and discounts belong to the
 * payment provider, not to a button here.
 */
export function grantTrial(actorId: string, subjectId: string, now = new Date()): void {
	requireAdmin(actorId);

	if (isSelfHosted()) throw new ValidationError({ key: 'errors.admin.aSelfHostedInstance' });
	if (hasPlanHistory(subjectId))
		throw new ValidationError({ key: 'errors.admin.thisAccountAlready' });

	startTrial(subjectId, now, actorId);
}

/**
 * End an account's plan on a chosen date, by an administrator's hand.
 *
 * An operator's tool, not a customer one: set it to yesterday and the
 * account shows exactly what a lapsed user sees, set it ahead and a trial
 * stretches. It moves only the dates this instance keeps — the provider's
 * own billing schedule is not touched, so use it on test accounts.
 */
export function setPlanEnd(actorId: string, subjectId: string, endsAt: string): void {
	requireAdmin(actorId);
	if (isSelfHosted()) throw new ValidationError({ key: 'errors.admin.aSelfHostedInstance' });

	const date = new Date(endsAt);
	if (isNaN(date.getTime())) throw new ValidationError({ key: 'errors.admin.thatIsNotADate' });
	const iso = date.toISOString();

	const row = db
		.select({
			id: subscriptions.id,
			plan: subscriptions.plan,
			status: subscriptions.status,
			provider: subscriptions.provider,
			trialEndsAt: subscriptions.trialEndsAt
		})
		.from(subscriptions)
		.where(eq(subscriptions.userId, subjectId))
		.get();
	if (!row) throw new NotFoundError({ key: 'errors.admin.thisAccountHasNoPlan' });

	// The nightly reconcile marks a run-out row `none`/`expired`, and a date
	// alone does not undo that: moved into the future, the row gets its plan
	// back in the shape it had — a trial, an invitation, or a paid period
	// that ends on the date.
	const now = new Date().toISOString();
	const revived =
		iso > now && (row.plan === 'none' || row.status === 'expired')
			? {
					plan: 'pro' as const,
					status: row.trialEndsAt
						? ('trialing' as const)
						: row.provider === 'invited'
							? ('active' as const)
							: ('canceled' as const)
				}
			: null;
	const trialing = (revived?.status ?? row.status) === 'trialing';

	db.update(subscriptions)
		.set({
			...revived,
			currentPeriodEnd: iso,
			...(trialing ? { trialEndsAt: iso } : {}),
			updatedAt: now
		})
		.where(eq(subscriptions.id, row.id))
		.run();
	record(subjectId, 'plan_end_set', { actorId, detail: { endsAt: iso } });
	if (revived)
		record(subjectId, 'plan_changed', {
			actorId,
			detail: { to: revived.plan, status: revived.status, until: iso }
		});
}

/** When the current plan runs out, for the operator's clock. */
function planEndsAt(userId: string): string | null {
	const row = db
		.select({
			currentPeriodEnd: subscriptions.currentPeriodEnd,
			trialEndsAt: subscriptions.trialEndsAt
		})
		.from(subscriptions)
		.where(eq(subscriptions.userId, userId))
		.get();
	return row?.currentPeriodEnd ?? row?.trialEndsAt ?? null;
}

function hasPlanHistory(userId: string): boolean {
	return (
		db
			.select({ id: subscriptions.id })
			.from(subscriptions)
			.where(eq(subscriptions.userId, userId))
			.get() !== undefined
	);
}

/**
 * Give or take away the role.
 *
 * An administrator cannot demote themselves: the instance would be left with
 * nobody who can promote anyone, and the way out of that is a database editor.
 */
export function setRole(actorId: string, subjectId: string, raw: unknown): void {
	requireAdmin(actorId);

	const role = str(raw, 'role', { max: 20 });
	if (!isRole(role)) throw new ValidationError({ key: 'errors.admin.unknownRole' });

	// You cannot take your own keys away. An instance whose last administrator
	// demoted themselves has nobody who can undo it, and the mistake is one
	// click from the button that does the legitimate thing.
	if (actorId === subjectId)
		throw new ValidationError({ key: 'errors.admin.changeSomebodyElseNotYourself' });

	// And you cannot take the owner's, because you would not be taking anything:
	// whoever installed the instance is an administrator by virtue of being
	// first, whatever this column says. Letting the change succeed would show a
	// "member" badge on somebody who still has every power.
	if (isInstanceOwner(subjectId) && role !== 'admin') {
		throw new ValidationError({ key: 'errors.admin.thisAccountOwnsTheInstance' });
	}

	const result = db.update(user).set({ role }).where(eq(user.id, subjectId)).run();
	if (result.changes === 0) throw new NotFoundError('account');

	record(subjectId, 'role_changed', { actorId, detail: { to: role } });
}

/**
 * Erase an account, having been made to type its address.
 *
 * The friction is the feature. A test account and a real one sit in the same
 * list, look alike, and are one row apart — and this is the button in the app
 * with no undo behind it at all: `deleteAccount` empties every table the person
 * owns inside one transaction, and there is nothing left to restore from
 * afterwards except a backup of the whole instance.
 *
 * So the confirmation is not a second click, which lands under the first. It is
 * the address of the account being deleted, typed. Somebody who has the wrong
 * row open types the wrong address and is told so, which is the only kind of
 * confirmation that catches the mistake it is there for. Case and surrounding
 * space are forgiven; nothing else is.
 *
 * Two accounts are refused outright rather than made harder:
 *
 * - **Yourself.** An administrator deleting their own account through the
 *   administration page is either a mistake or a thing to do from the account
 *   page, where it belongs and where it asks properly.
 * - **The instance's owner**, who is an administrator by virtue of being first
 *   and whose deletion would leave nobody able to undo anything.
 */
export function deleteAccountAsAdmin(actorId: string, subjectId: string, typed: unknown): void {
	requireAdmin(actorId);

	if (actorId === subjectId) {
		throw new ValidationError({ key: 'errors.admin.deleteYourOwnAccountFrom' });
	}
	if (isInstanceOwner(subjectId)) {
		throw new ValidationError({ key: 'errors.admin.thisAccountOwnsTheInstanceAndCannot' });
	}

	const subject = accountById(subjectId);
	const said = str(typed, 'address', { max: 320 }).trim().toLowerCase();
	if (said !== subject.email.trim().toLowerCase()) {
		throw new ValidationError({ key: 'errors.admin.thatIsNotThisAccounts' });
	}

	/*
	 * Written down before it happens, because afterwards there is no row to
	 * hang it on: `audit_events` is one of the tables the delete empties, and a
	 * record of the deletion filed against the deleted account would go with
	 * it. This one is filed against the administrator who did it.
	 */
	record(actorId, 'account_deleted', {
		actorId,
		detail: { email: subject.email, subjectId }
	});

	deleteAccount(subjectId);
}

/** How many events the instance has recorded lately, for the admin landing. */
export function recentEvents(limit = 25) {
	const rows = db
		.select({
			id: auditEvents.id,
			userId: auditEvents.userId,
			actorId: auditEvents.actorId,
			event: auditEvents.event,
			detail: auditEvents.detail,
			createdAt: auditEvents.createdAt,
			email: user.email
		})
		.from(auditEvents)
		// Left, not inner: a self-deletion's row has no account left to join.
		.leftJoin(user, eq(auditEvents.userId, user.id))
		.orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
		.limit(limit)
		.all();

	/*
	 * A deletion is filed against whoever survives it — the administrator, or
	 * nobody — with the deleted address in the detail. The joined email would
	 * answer "who pressed the button"; the question this column answers is
	 * "whose account", so for that one event the detail wins.
	 */
	return rows.map(({ detail, ...row }) => {
		if (row.event !== 'account_deleted') return row;
		try {
			const email = JSON.parse(detail).email;
			return typeof email === 'string' ? { ...row, email } : row;
		} catch {
			return row;
		}
	});
}

/** Words, not plan ids: "trial" and "lapsed" answer the operator's question. */
function describePlan(userId: string): string {
	const entitlement = resolvePlan(userId);
	if (entitlement.source === 'self-hosted') return 'self-hosted';
	if (entitlement.source === 'trial') return 'trial';
	if (entitlement.source === 'lapsed') return 'lapsed';
	if (entitlement.source === 'invited') return 'invited';

	/*
	 * A family plan, said from whichever end this account is.
	 *
	 * The payer and a member used to read as the same bare plan id, so the
	 * operator could not tell one paid account from five riding on it — the
	 * exact question support gets when a family's card fails.
	 */
	if (entitlement.source === 'family') {
		const owner = seatOwnerAccount(userId);
		return owner ? `on ${owner.name}'s plan` : 'family seat';
	}
	const seats = seatsFor(userId);
	if (seats > 1) {
		return `family payer, ${membersOf(userId).length + 1} of ${seats} seats`;
	}
	return entitlement.plan === 'pro' ? 'subscribed' : 'not subscribed';
}

function sessionCount(userId: string): number {
	return (
		db
			.select({ n: count() })
			.from(session)
			.where(and(eq(session.userId, userId)))
			.get()?.n ?? 0
	);
}
