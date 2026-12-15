import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '$lib/db/index.js';
import {
	activities,
	exceptionalTasks,
	exceptionalTaskTags,
	recurringTasks,
	recurringTaskTags,
	reminderRules,
	taskRecords,
	todoTasks
} from '$lib/db/schema.js';
import type { ReminderSource } from '$lib/reminder-notice';
import type { Ctx } from './ctx.js';

/**
 * Where a reminder comes from, and when the thing it is about starts.
 *
 * A notification that says only "Gym" and a clock reading leaves the person
 * to work out both: whether this is the reminder they set on the block or the
 * one every "health" block gets, and how long they have. A reminder row does
 * not say which rule wrote it, so the rule is recognised by its lead: the
 * reminder rings `lead` minutes before the occurrence, and the block's own
 * lead, then its extra ones, then its activity's, category's and tags' rules
 * are asked in that order whether that is theirs. The block's own wins a tie:
 * it is what the person said about this block in particular.
 */
export type ReminderOrigin = { source: ReminderSource | null; startsAt: string | null };

type Row = { id: number; subjectKind: string; subjectId: number | null; remindAt: string };

const MS_PER_MINUTE = 60_000;

/** Minutes from one naive wall-clock time to another. */
function minutesBetween(from: string, to: string): number {
	return Math.round(
		(Date.parse(`${to.slice(0, 19)}Z`) - Date.parse(`${from.slice(0, 19)}Z`)) / MS_PER_MINUTE
	);
}

export function reminderOrigins(ctx: Ctx, rows: Row[]): Map<number, ReminderOrigin> {
	const out = new Map<number, ReminderOrigin>();
	const instanceIds = rows
		.filter((r) => r.subjectKind === 'instance' && r.subjectId !== null)
		.map((r) => r.subjectId!);
	const todoIds = rows
		.filter((r) => r.subjectKind === 'todo' && r.subjectId !== null)
		.map((r) => r.subjectId!);

	const blocks = new Map(
		(instanceIds.length === 0
			? []
			: db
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
					.where(and(eq(taskRecords.userId, ctx.userId), inArray(taskRecords.id, instanceIds)))
					.all()
		).map((b) => [b.id, b])
	);

	const todos = new Map(
		(todoIds.length === 0
			? []
			: db
					.select({
						id: todoTasks.id,
						scheduledDate: todoTasks.scheduledDate,
						scheduledTime: todoTasks.scheduledTime
					})
					.from(todoTasks)
					.where(and(eq(todoTasks.userId, ctx.userId), inArray(todoTasks.id, todoIds)))
					.all()
		).map((t) => [t.id, t])
	);

	const rules =
		blocks.size === 0
			? []
			: db.select().from(reminderRules).where(eq(reminderRules.userId, ctx.userId)).all();
	const tagsOf = (kind: 'slot' | 'oneoff', id: number): number[] => {
		const table = kind === 'slot' ? recurringTaskTags : exceptionalTaskTags;
		return db
			.select({ tagId: table.tagId })
			.from(table)
			.where(and(eq(table.taskId, id), eq(table.userId, ctx.userId)))
			.all()
			.map((row) => row.tagId);
	};

	for (const row of rows) {
		if (row.subjectKind === 'todo') {
			const todo = row.subjectId === null ? undefined : todos.get(row.subjectId);
			out.set(row.id, {
				source: 'task',
				startsAt:
					todo?.scheduledDate && todo.scheduledTime
						? `${todo.scheduledDate}T${todo.scheduledTime}:00`
						: null
			});
			continue;
		}
		if (row.subjectKind !== 'instance') {
			out.set(row.id, { source: null, startsAt: null });
			continue;
		}
		const block = row.subjectId === null ? undefined : blocks.get(row.subjectId);
		if (!block) {
			out.set(row.id, { source: null, startsAt: null });
			continue;
		}
		const lead = minutesBetween(row.remindAt, block.scheduledAt);
		const kind = block.slotId !== null ? ('slot' as const) : ('oneoff' as const);
		const blockId = (block.slotId ?? block.exceptionalId)!;
		const ruled = (targetKind: string, targetId: number | null) =>
			targetId !== null &&
			rules.some(
				(r) => r.targetKind === targetKind && r.targetId === targetId && r.leadMinutes === lead
			);
		let source: ReminderSource = 'task';
		if (block.ownLead !== lead && !ruled(kind, blockId)) {
			if (ruled('activity', block.activityId)) source = 'activity';
			else if (ruled('category', block.categoryId)) source = 'category';
			else if (
				rules.some((r) => r.targetKind === 'tag' && r.leadMinutes === lead) &&
				tagsOf(kind, blockId).some((tag) => ruled('tag', tag))
			)
				source = 'tag';
		}
		out.set(row.id, { source, startsAt: block.scheduledAt });
	}
	return out;
}
