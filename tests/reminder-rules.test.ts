/**
 * Reminders said once for many blocks.
 *
 * What is worth pinning: every rule that applies rings on its own — the
 * block's own lead, its activity's, its category's — two on the same minute
 * are one reminder, a rule reaches what is already on the plan, removing it
 * takes back only what nothing else asks for, leads can be days long, and a
 * stranger can neither use nor touch somebody else's.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeDatabase, OWNER, seedAccounts, STRANGER } from './helpers/db';

const database = makeDatabase();
seedAccounts(database.path);
afterAll(() => database.remove());

type Services = {
	reminders: typeof import('../src/lib/services/reminders');
	rules: typeof import('../src/lib/services/reminder-rules');
	slots: typeof import('../src/lib/services/slots');
	instances: typeof import('../src/lib/services/instances');
	activities: typeof import('../src/lib/services/activities');
};

let s: Services;
let ctx: { userId: string; now: Date; tz: string };
let theirs: { userId: string; now: Date; tz: string };
let category: number;
let activity: number;

const times = () =>
	s.reminders
		.listReminders(ctx)
		.filter((r) => r.subjectKind === 'instance')
		.map((r) => r.remindAt)
		.sort();

beforeAll(async () => {
	s = {
		reminders: await import('../src/lib/services/reminders'),
		rules: await import('../src/lib/services/reminder-rules'),
		slots: await import('../src/lib/services/slots'),
		instances: await import('../src/lib/services/instances'),
		activities: await import('../src/lib/services/activities')
	};
	// Monday 2026-08-17, 08:00.
	ctx = { userId: OWNER, now: new Date('2026-08-17T08:00:00'), tz: 'UTC' };
	theirs = { ...ctx, userId: STRANGER };
	category = s.activities.createCategory(ctx, { name: 'Health', color: '#0f766e' });
	activity = s.activities.createActivity(ctx, { name: 'Gym', categoryId: category });
});

describe('rules', () => {
	test('every lead that applies rings, each on its own', () => {
		s.rules.addRule(ctx, { kind: 'activity', targetId: activity, leadMinutes: 30 });
		s.rules.addRule(ctx, { kind: 'category', targetId: category, leadMinutes: 3 * 24 * 60 });
		// The same minute twice is one reminder.
		s.rules.addRule(ctx, { kind: 'category', targetId: category, leadMinutes: 30 });

		s.slots.createSlot(ctx, {
			weekday: 3,
			startTime: '18:00',
			durationMinutes: 60,
			mode: 'activity',
			activityId: activity,
			remindLeadMinutes: 10
		});
		s.instances.generateInstances(
			ctx,
			new Date('2026-08-20T00:00:00'),
			new Date('2026-08-21T00:00:00')
		);
		expect(times()).toEqual(['2026-08-17T18:00:00', '2026-08-20T17:30:00', '2026-08-20T17:50:00']);
	});

	test('each says where it comes from and when the block starts', () => {
		// The same three: the category's three days, the activity's half hour
		// (the category asks for that minute too; the narrower rule names it),
		// and the block's own ten minutes.
		const said = s.reminders
			.upcomingReminders(ctx)
			.map((r) => [r.remindAt, r.source, r.startsAt])
			.sort();
		expect(said).toEqual([
			['2026-08-17T18:00:00', 'category', '2026-08-20T18:00:00'],
			['2026-08-20T17:30:00', 'activity', '2026-08-20T18:00:00'],
			['2026-08-20T17:50:00', 'task', '2026-08-20T18:00:00']
		]);
		// A stranger's ask about the same rows learns nothing.
		expect(s.reminders.upcomingReminders(theirs)).toEqual([]);
	});

	test('a rule added later reaches what is already on the plan, and goes again when removed', () => {
		const tenHours = 10 * 60;
		const id = s.rules.addRule(ctx, {
			kind: 'activity',
			targetId: activity,
			leadMinutes: tenHours
		})!;
		expect(times()).toContain('2026-08-20T08:00:00');

		s.rules.removeRule(ctx, id);
		expect(times()).not.toContain('2026-08-20T08:00:00');
		// The 30-minute one is still asked for by the category, so it stays.
		const thirty = s.rules
			.listRules(ctx)
			.find((r) => r.kind === 'activity' && r.leadMinutes === 30)!;
		s.rules.removeRule(ctx, thirty.id);
		expect(times()).toContain('2026-08-20T17:30:00');
	});

	test('a block can have more leads of its own', () => {
		const block = s.slots.createExceptional(ctx, {
			date: '2026-08-21',
			startTime: '12:00',
			durationMinutes: 30,
			mode: 'category',
			categoryId: category
		});
		s.rules.setBlockLeads(ctx, 'oneoff', block, ['60', '1440']);
		expect(s.rules.blockLeads(ctx, 'oneoff', block)).toEqual([60, 1440]);
		s.instances.generateOneOffs(
			ctx,
			new Date('2026-08-21T00:00:00'),
			new Date('2026-08-22T00:00:00')
		);
		expect(times()).toEqual(expect.arrayContaining(['2026-08-20T12:00:00', '2026-08-21T11:00:00']));
	});

	test('a rule lead that has already gone by is not written, so nothing rings late', () => {
		s.slots.createExceptional(ctx, {
			date: '2026-08-18',
			startTime: '07:00',
			durationMinutes: 30,
			mode: 'category',
			categoryId: category
		});
		s.instances.generateOneOffs(
			ctx,
			new Date('2026-08-18T00:00:00'),
			new Date('2026-08-19T00:00:00')
		);
		// Three days before Tuesday is the Saturday already gone.
		expect(times()).not.toContain('2026-08-15T07:00:00');
	});

	test('the list names what each rule hangs off', () => {
		const names = s.rules.listRules(ctx).map((r) => `${r.kind}:${r.targetName}:${r.leadMinutes}`);
		expect(names).toContain('category:Health:4320');
	});

	test('a stranger can neither hang a rule on it nor take one off', () => {
		expect(() =>
			s.rules.addRule(theirs, { kind: 'category', targetId: category, leadMinutes: 5 })
		).toThrow();
		const mine = s.rules.listRules(ctx)[0];
		expect(() => s.rules.removeRule(theirs, mine.id)).toThrow();
		expect(s.rules.listRules(theirs)).toEqual([]);
	});

	test('a lead of years is allowed and a negative one is not', () => {
		expect(() =>
			s.rules.addRule(ctx, { kind: 'category', targetId: category, leadMinutes: 365 * 24 * 60 })
		).not.toThrow();
		expect(() =>
			s.rules.addRule(ctx, { kind: 'category', targetId: category, leadMinutes: -1 })
		).toThrow();
	});
});
