/**
 * Who may take whose keys away.
 *
 * Two rules that look like politeness and are not: an instance whose last
 * administrator demoted themselves has nobody who can undo it, and demoting the
 * account that owns the instance would appear to work while changing nothing —
 * whoever installed it is an administrator whatever the column says.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeDatabase, OWNER, seedAccounts, STRANGER } from './helpers/db';
import { refusal } from './helpers/refusal';

const database = makeDatabase();
seedAccounts(database.path);
afterAll(() => database.remove());

let admin: typeof import('../src/lib/server/services/admin');

beforeAll(async () => {
	admin = await import('../src/lib/server/services/admin');
	// The fixture's first account owns the instance; make the other one an
	// administrator so there are two of them to act on each other.
	admin.setRole(OWNER, STRANGER, 'admin');
});

describe('setRole', () => {
	test('an administrator cannot demote themselves', () => {
		expect(refusal(() => admin.setRole(STRANGER, STRANGER, 'member'))).toMatch(/yourself/i);
		expect(admin.roleOf(STRANGER)).toBe('admin');
	});

	test('nor promote themselves, which is the same rule', () => {
		expect(refusal(() => admin.setRole(OWNER, OWNER, 'admin'))).toMatch(/yourself/i);
	});

	test('the instance owner cannot be demoted by anybody', () => {
		// It would show a "member" badge on somebody who still has every power.
		expect(refusal(() => admin.setRole(STRANGER, OWNER, 'member'))).toMatch(/owns the instance/i);
		expect(admin.isAdmin(OWNER)).toBe(true);
	});

	test('an administrator can still demote another one', () => {
		admin.setRole(OWNER, STRANGER, 'member');
		expect(admin.roleOf(STRANGER)).toBe('member');
		admin.setRole(OWNER, STRANGER, 'admin');
	});

	test('an unknown role is refused rather than stored', () => {
		expect(refusal(() => admin.setRole(OWNER, STRANGER, 'superuser'))).toMatch(/unknown role/i);
	});
});

describe('searchAccounts', () => {
	test('lists administrators first, even when a member joined more recently', () => {
		// The default order is newest first, so the only decisive shape is an
		// administrator who is *older* than a member. Hence the newcomer.
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const Database = require('better-sqlite3');
		const raw = new Database(database.path);
		raw
			.prepare(
				`insert into user (id, name, email, email_verified, created_at, updated_at)
				 values (?, ?, ?, 0, '2026-06-01T00:00:00', '2026-06-01T00:00:00')`
			)
			.run('newcomer', 'Newcomer', 'newcomer@test.invalid');
		raw.close();

		const accounts = admin.searchAccounts('');
		const roles = accounts.map((a) => a.role);
		expect(roles).toContain('admin');
		expect(roles).toContain('member');
		expect(roles.lastIndexOf('admin')).toBeLessThan(roles.indexOf('member'));

		// And without the rule, the newcomer would have been first.
		expect(accounts[0].id).not.toBe('newcomer');
	});

	test('orders by last activity before the limit, not after it', () => {
		// The oldest account, active a moment ago, must head the list even when
		// the list is too short to hold the newest accounts and it as well.
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const Database = require('better-sqlite3');
		const raw = new Database(database.path);
		const now = Date.now();
		const insert = raw.prepare(
			`insert into user (id, name, email, email_verified, created_at, updated_at, last_active_at)
			 values (?, ?, ?, 0, ?, ?, ?)`
		);
		// After the fixture's owner, who must stay the first account.
		insert.run('veteran', 'Veteran', 'veteran@test.invalid', '2026-02-01', '2026-02-01', now);
		for (let i = 0; i < 3; i++) {
			const joined = `2026-07-0${i + 1}`;
			insert.run(`recent${i}`, 'Recent', `recent${i}@test.invalid`, joined, joined, now - 60_000);
		}
		raw.close();

		const listed = admin.searchAccounts('', 'active', 'desc', 2).map((a) => a.id);
		expect(listed[0]).toBe('veteran');

		// And the other way round, it is the never-active accounts that lead.
		const oldest = admin.searchAccounts('', 'active', 'asc');
		expect(oldest[0].lastActiveAt).toBeNull();
		expect(oldest.at(-1)?.id).toBe('veteran');
	});

	test('marks whoever owns the instance', () => {
		const owner = admin.searchAccounts('').find((a) => a.id === OWNER);
		expect(owner?.isOwner).toBe(true);
	});
});

/**
 * Deleting somebody, and the address that has to be typed first.
 *
 * The only action in the app with nothing behind it to restore from: every
 * table the person owns is emptied in one transaction. So the confirmation is
 * not a second click — a click lands where the first one was — but the address
 * of the account being deleted, which is the only thing that catches the
 * mistake actually worth catching: having the wrong account open.
 */
describe('deleteAccountAsAdmin', () => {
	/** A third account, since the two in the fixture are needed by everything else. */
	function makeVictim(email: string): string {
		const id = `to-delete-${email}`;
		database.exec(
			`insert into user (id, name, email, email_verified, created_at, updated_at)
			 values (?, 'Doomed', ?, 0, '2026-01-01T00:00:00', '2026-01-01T00:00:00')`,
			id,
			email
		);
		return id;
	}

	function exists(id: string): boolean {
		return Boolean(database.get('select id from user where id = ?', id));
	}

	test('refuses a member who is not an administrator', () => {
		const id = makeVictim('a@test.invalid');
		database.exec("update user set role = 'member' where id = ?", STRANGER);
		expect(() => admin.deleteAccountAsAdmin(STRANGER, id, 'a@test.invalid')).toThrow();
		expect(exists(id)).toBe(true);
		database.exec("update user set role = 'admin' where id = ?", STRANGER);
	});

	test('refuses a typed address that is not this account’s', () => {
		const id = makeVictim('b@test.invalid');

		expect(refusal(() => admin.deleteAccountAsAdmin(STRANGER, id, 'a@test.invalid'))).toMatch(
			/address/i
		);
		expect(exists(id), 'the wrong address still deleted the account').toBe(true);
	});

	test('and an empty one', () => {
		const id = makeVictim('c@test.invalid');
		expect(() => admin.deleteAccountAsAdmin(STRANGER, id, '')).toThrow();
		expect(exists(id)).toBe(true);
	});

	test('forgives case and surrounding space, and nothing else', () => {
		const id = makeVictim('d@test.invalid');
		admin.deleteAccountAsAdmin(STRANGER, id, '  D@Test.Invalid ');
		expect(exists(id)).toBe(false);
	});

	test('refuses your own account, whatever you type', () => {
		expect(
			refusal(() => admin.deleteAccountAsAdmin(STRANGER, STRANGER, 'stranger@test.invalid'))
		).toMatch(/Settings/i);
		expect(exists(STRANGER)).toBe(true);
	});

	test('refuses the account that owns the instance', () => {
		expect(
			refusal(() => admin.deleteAccountAsAdmin(STRANGER, OWNER, 'owner@test.invalid'))
		).toMatch(/owns the instance/i);
		expect(exists(OWNER)).toBe(true);
	});

	/**
	 * Filed against the administrator, not the account. `audit_events` is one of
	 * the tables the delete empties, so a record written against the person
	 * being deleted would go down with them.
	 */
	test('leaves a record that survives the deletion', () => {
		const id = makeVictim('e@test.invalid');
		admin.deleteAccountAsAdmin(STRANGER, id, 'e@test.invalid');

		const row = database.get(
			"select user_id, detail from audit_events where event = 'account_deleted' order by id desc limit 1"
		) as { user_id: string; detail: string } | undefined;

		expect(row?.user_id).toBe(STRANGER);
		expect(row?.detail).toContain('e@test.invalid');
	});

	/**
	 * Filed against the administrator, but *about* the deleted account — and
	 * every reader (the admin page here, the ops digest on the server) must say
	 * the deleted address. The digest once announced the admin's own account
	 * deleted, twice, on a day two other accounts were.
	 */
	test('and every reader names the deleted account, not the administrator', () => {
		const id = makeVictim('f@test.invalid');
		admin.deleteAccountAsAdmin(STRANGER, id, 'f@test.invalid');

		const shown = admin.recentEvents(5).find((e) => e.event === 'account_deleted');
		expect(shown?.email).toBe('f@test.invalid');
		expect(shown?.email).not.toBe('stranger@test.invalid');
	});
});
