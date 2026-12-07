import { and, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '$lib/db/index.js';
import {
	activities,
	categories,
	exceptionalTasks,
	exceptionalTaskTags,
	recurringTasks,
	recurringTaskTags,
	reminderRules,
	reminders,
	tags,
	taskRecords
} from '$lib/db/schema.js';
import { MAX_LEAD_MINUTES } from '$lib/reminder-lead';
import type { Ctx } from './ctx.js';
import { NotFoundError, ValidationError } from './errors.js';
import { created, localOfInstant } from './time.js';
import { num } from './validate.js';
import { createReminder } from './reminders.js';

/**
 * Reminders said once for many blocks — see `reminder_rules` in the schema.
 *
 * Every rule that applies to an occurrence writes its own reminder row, and
 * they do not compete: a block's own lead, its activity's, its category's and
 * each of its tags' all ring. Two that land on the same minute are one row,
 * because `createReminder` keys a block's reminder by the occurrence and the
 * time — one notification, not two at once.
 */

/** What a rule can hang off. The two block kinds are a block's own extra leads. */
export const RULE_KINDS = ['activity', 'category', 'tag', 'slot', 'oneoff'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];
/** The three that the reminders page lists in sections of their own. */
export const RULE_SECTIONS = ['activity', 'category', 'tag'] as const;

export type ReminderRule = {
	id: number;
	kind: RuleKind;
	targetId: number;
	/** What it hangs off, by name: the activity, the category, the tag. */
	targetName: string;
	leadMinutes: number;
};

function kindOf(raw: unknown): RuleKind {
	if ((RULE_KINDS as readonly unknown[]).includes(raw)) return raw as RuleKind;
	throw new ValidationError({ key: 'errors.reminderRules.whatItIsFor' });
}

function leadOf(raw: unknown): number {
	return num(raw, 'minutes', { int: true, min: 0, max: MAX_LEAD_MINUTES });
}

/** The target, if it is this account's — a stranger's id answers as not found. */
function ownedTarget(ctx: Ctx, kind: RuleKind, raw: unknown): number {
	const id = num(raw, 'target', { int: true, min: 1 });
	const table =
		kind === 'activity'
			? activities
			: kind === 'category'
				? categories
				: kind === 'tag'
					? tags
					: kind === 'slot'
						? recurringTasks
						: exceptionalTasks;
	const row = db
		.select({ id: table.id })
		.from(table)
		.where(and(eq(table.id, id), eq(table.userId, ctx.userId)))
		.get();
	if (!row) throw new NotFoundError(kind);
	return row.id;
}

/** Every rule this account has, each with the name of what it hangs off. */
export function listRules(ctx: Ctx): ReminderRule[] {
	const rows = db
		.select()
		.from(reminderRules)
		.where(eq(reminderRules.userId, ctx.userId))
		.orderBy(reminderRules.targetKind, reminderRules.targetId, reminderRules.leadMinutes)
		.all();
	const names = new Map<string, string>();
	const nameAll = (kind: RuleKind, list: { id: number; name: string | null }[]) =>
		list.forEach((one) => names.set(`${kind}:${one.id}`, one.name ?? ''));
	nameAll(
		'activity',
		db
			.select({ id: activities.id, name: activities.name })
			.from(activities)
			.where(eq(activities.userId, ctx.userId))
			.all()
	);
	nameAll(
		'category',
		db
			.select({ id: categories.id, name: categories.name })
			.from(categories)
			.where(eq(categories.userId, ctx.userId))
			.all()
	);
	nameAll(
		'tag',
		db.select({ id: tags.id, name: tags.name }).from(tags).where(eq(tags.userId, ctx.userId)).all()
	);
	return rows
		.filter(
			(row) =>
				row.targetKind === 'slot' ||
				row.targetKind === 'oneoff' ||
				names.has(`${row.targetKind}:${row.targetId}`)
		)
		.map((row) => ({
			id: row.id,
			kind: row.targetKind,
			targetId: row.targetId,
			targetName: names.get(`${row.targetKind}:${row.targetId}`) ?? '',
			leadMinutes: row.leadMinutes
		}));
}

/** A block's extra leads — its first is still its own `remind_lead_minutes`. */
export function blockLeads(ctx: Ctx, kind: 'slot' | 'oneoff', blockId: number): number[] {
	return db
		.select({ lead: reminderRules.leadMinutes })
		.from(reminderRules)
		.where(
			and(
				eq(reminderRules.userId, ctx.userId),
				eq(reminderRules.targetKind, kind),
				eq(reminderRules.targetId, blockId)
			)
		)
		.orderBy(reminderRules.leadMinutes)
		.all()
		.map((row) => row.lead);
}

/** Remind this long before every block of this activity, category or tag. */
export function addRule(ctx: Ctx, raw: { kind: unknown; targetId: unknown; leadMinutes: unknown }) {
	const kind = kindOf(raw.kind);
	const targetId = ownedTarget(ctx, kind, raw.targetId);
	const leadMinutes = leadOf(raw.leadMinutes);
	const row = db
		.insert(reminderRules)
		.values({ ...created(ctx), userId: ctx.userId, targetKind: kind, targetId, leadMinutes })
		.onConflictDoNothing()
		.returning({ id: reminderRules.id })
		.get();
	applyRulesAhead(ctx);
	return row?.id ?? null;
}

/** Stop one. Not found and not yours are the same answer. */
export function removeRule(ctx: Ctx, rawId: unknown): void {
	const id = num(rawId, 'rule', { int: true, min: 1 });
	const gone = db
		.delete(reminderRules)
		.where(and(eq(reminderRules.id, id), eq(reminderRules.userId, ctx.userId)))
		.returning({ kind: reminderRules.targetKind, lead: reminderRules.leadMinutes })
		.get();
	if (!gone) throw new NotFoundError('rule');
	forgetLeadAhead(ctx, gone.lead);
}

/** A block's extra leads, replaced whole — what the block form posts. */
export function setBlockLeads(
	ctx: Ctx,
	kind: 'slot' | 'oneoff',
	rawBlockId: unknown,
	rawLeads: unknown[]
): void {
	const blockId = ownedTarget(ctx, kind, rawBlockId);
	const leads = [...new Set(rawLeads.filter((one) => one !== '' && one !== null).map(leadOf))];
	const before = blockLeads(ctx, kind, blockId);
	db.delete(reminderRules)
		.where(
			and(
				eq(reminderRules.userId, ctx.userId),
				eq(reminderRules.targetKind, kind),
				eq(reminderRules.targetId, blockId)
			)
		)
		.run();
	for (const leadMinutes of leads)
		db.insert(reminderRules)
			.values({
				...created(ctx),
				userId: ctx.userId,
				targetKind: kind,
				targetId: blockId,
				leadMinutes
			})
			.onConflictDoNothing()
			.run();
	for (const lead of before) if (!leads.includes(lead)) forgetLeadAhead(ctx, lead);
	applyRulesAhead(ctx);
}

/** A block, as far as rules care: which block, and what it is of. */
export type RuledBlock = {
	kind: 'slot' | 'oneoff';
	id: number;
	activityId: number | null;
	categoryId: number | null;
};

/**
 * Every lead the rules give a block, apart from its own first one.
 *
 * Loaded once per pass — generation makes a week of occurrences at a time and
 * asking per occurrence would be a query each — and answered from memory.
 */
export function ruleLeads(ctx: Ctx): (block: RuledBlock) => number[] {
	const rules = db.select().from(reminderRules).where(eq(reminderRules.userId, ctx.userId)).all();
	if (rules.length === 0) return () => [];
	const by = new Map<string, number[]>();
	for (const rule of rules) {
		const key = `${rule.targetKind}:${rule.targetId}`;
		by.set(key, [...(by.get(key) ?? []), rule.leadMinutes]);
	}
	const wantsTags = rules.some((rule) => rule.targetKind === 'tag');
	const tagCache = new Map<string, number[]>();
	const tagsOf = (block: RuledBlock): number[] => {
		if (!wantsTags) return [];
		const key = `${block.kind}:${block.id}`;
		if (!tagCache.has(key)) {
			const table = block.kind === 'slot' ? recurringTaskTags : exceptionalTaskTags;
			tagCache.set(
				key,
				db
					.select({ tagId: table.tagId })
					.from(table)
					.where(and(eq(table.taskId, block.id), eq(table.userId, ctx.userId)))
					.all()
					.map((row) => row.tagId)
			);
		}
		return tagCache.get(key)!;
	};
	return (block) => {
		const leads = [
			...(by.get(`${block.kind}:${block.id}`) ?? []),
			...(block.activityId !== null ? (by.get(`activity:${block.activityId}`) ?? []) : []),
			...(block.categoryId !== null ? (by.get(`category:${block.categoryId}`) ?? []) : []),
			...tagsOf(block).flatMap((tag) => by.get(`tag:${tag}`) ?? [])
		];
		return [...new Set(leads)];
	};
}

/** The occurrences still ahead, with what rules need to know about each. */
function occurrencesAhead(ctx: Ctx) {
	const today = localOfInstant(ctx.now, ctx.tz).slice(0, 10);
	return db
		.select({
			id: taskRecords.id,
			scheduledAt: taskRecords.scheduledAt,
			slotId: taskRecords.slotId,
			exceptionalId: taskRecords.exceptionalSlotId,
			ownLead: sql<
				number | null
			>`coalesce(${recurringTasks.remindLeadMinutes}, ${exceptionalTasks.remindLeadMinutes})`,
			activityId: sql<
				number | null
			>`coalesce(${taskRecords.resolvedActivityId}, ${recurringTasks.activityId}, ${exceptionalTasks.activityId})`,
			categoryId: sql<
				number | null
			>`coalesce(${recurringTasks.categoryId}, ${exceptionalTasks.categoryId}, ${activities.categoryId})`
		})
		.from(taskRecords)
		.leftJoin(recurringTasks, eq(taskRecords.slotId, recurringTasks.id))
		.leftJoin(exceptionalTasks, eq(taskRecords.exceptionalSlotId, exceptionalTasks.id))
		.leftJoin(
			activities,
			eq(
				activities.id,
				sql`coalesce(${taskRecords.resolvedActivityId}, ${recurringTasks.activityId}, ${exceptionalTasks.activityId})`
			)
		)
		.where(
			and(
				eq(taskRecords.userId, ctx.userId),
				gte(taskRecords.scheduledAt, today),
				or(eq(taskRecords.status, 'todo'), eq(taskRecords.status, 'doing'))
			)
		)
		.all()
		.filter((row) => row.slotId !== null || row.exceptionalId !== null)
		.map((row) => ({
			...row,
			block: {
				kind: row.slotId !== null ? ('slot' as const) : ('oneoff' as const),
				id: (row.slotId ?? row.exceptionalId)!,
				activityId: row.activityId,
				categoryId: row.categoryId
			}
		}));
}

/**
 * The rules, written onto what is already on the plan.
 *
 * Occurrences are made ahead of time, so a rule added today would otherwise
 * only reach the ones generated after it. Writing is idempotent, so this can
 * run after any change.
 */
export function applyRulesAhead(ctx: Ctx): number {
	const leadsOf = ruleLeads(ctx);
	const now = localOfInstant(ctx.now, ctx.tz);
	let written = 0;
	for (const one of occurrencesAhead(ctx))
		for (const lead of leadsOf(one.block)) {
			try {
				if (at(one.scheduledAt, lead) <= now) continue;
				createReminder(ctx, { subjectId: one.id, at: lead });
				written++;
			} catch {
				// An occurrence whose time cannot be read: it keeps what it has.
			}
		}
	return written;
}

/**
 * A lead nobody asks for any more, taken off what is ahead.
 *
 * Only the rows nothing else still asks for at that minute — the block's own
 * lead or another rule — and only ones that have not rung.
 */
function forgetLeadAhead(ctx: Ctx, lead: number): void {
	const leadsOf = ruleLeads(ctx);
	const stale: { id: number; when: string }[] = [];
	for (const one of occurrencesAhead(ctx)) {
		if (one.ownLead === lead || leadsOf(one.block).includes(lead)) continue;
		stale.push({ id: one.id, when: at(one.scheduledAt, lead) });
	}
	for (const { id, when } of stale)
		db.delete(reminders)
			.where(
				and(
					eq(reminders.userId, ctx.userId),
					eq(reminders.subjectKind, 'instance'),
					eq(reminders.subjectId, id),
					eq(reminders.remindAt, when),
					isNull(reminders.deliveredAt)
				)
			)
			.run();
}

/** The wall-clock minute `lead` minutes before `scheduledAt`, as reminders store it. */
function at(scheduledAt: string, lead: number): string {
	const moment = new Date(`${scheduledAt.slice(0, 19)}`);
	moment.setMinutes(moment.getMinutes() - lead);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}T${pad(moment.getHours())}:${pad(moment.getMinutes())}:00`;
}

/** The rules on things that are gone, removed with them. */
export function dropRulesFor(ctx: Ctx, kind: RuleKind, targetIds: number[]): void {
	if (targetIds.length === 0) return;
	db.delete(reminderRules)
		.where(
			and(
				eq(reminderRules.userId, ctx.userId),
				eq(reminderRules.targetKind, kind),
				inArray(reminderRules.targetId, targetIds)
			)
		)
		.run();
}
