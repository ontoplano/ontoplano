import { ratingsFromForm } from '$lib/ratings';
import {
	archiveTodo,
	createTodo,
	delegateTodo,
	promoteTodo,
	deleteTodo,
	batchTodos,
	isBatchVerb,
	scheduleTodo,
	setTodoAttribute,
	setTodoStatus,
	setTodoRatings,
	swapTiedTodos,
	tagTodo,
	updateTodo
} from '$lib/services/todos';
import { ValidationError } from '$lib/services/errors';
import { attributesPatchFromFormData } from '$lib/services/task-attributes';
import { formAction } from '$lib/services/scoped-actions';
import { db } from '$lib/db/index';
import { TIME_PATTERN, num, str } from '$lib/services/validate';
import { localOfInstant } from '$lib/services/time';
import type { Ctx } from '$lib/services/ctx';
import type { TodoInput } from '$lib/services/todos';

/**
 * Everything that can be done to a todo, wherever the row is on screen.
 *
 * In `services` rather than `server`, where it used to be: nothing here needs
 * a server. It is form handlers over the todo service, and the to-do room is
 * one of the rooms a phone-only instance carries — so a file under
 * `$lib/server` was a route compiled into the device's worker importing from a
 * directory that must never reach it. It happened to work because this file
 * touches no Node API; the next thing added to it would not have.
 *
 * The to-do room shows every todo; a notebook shows the ones filed under it,
 * and operating on one there has to mean the same thing — tick it off, put it
 * on a day, edit it, put it away, delete it. The handlers live here so the two
 * screens run the same code rather than two copies that drift.
 *
 * They are mounted under different names on the two routes: a notebook page
 * already has a `delete` and an `update` of its own, so there they are
 * `todoDelete` and `todoUpdate`. `TODO_ACTIONS` below names them for the
 * markup, so a form never spells an action out.
 */
/**
 * `{ attributes }` when the form carried the attributes fold, nothing when it
 * did not: the board's inline editor has no fold and must not clear them.
 */
function attributesFrom(formData: FormData) {
	const attributes = attributesPatchFromFormData(formData);
	return attributes === undefined ? {} : { attributes };
}

/**
 * The when of a task form: a day, an hour on it, and how long.
 *
 * An hour and a length together are a block — what a drag on the calendar
 * makes — so a task given both leaves the list for the plan. An hour alone
 * keeps it a task, drawn at that hour; a day alone, on that day. A length
 * with no hour has nowhere to start and is ignored. An hour with no day is
 * today's, as the form fills it in.
 */
function whenFrom(formData: FormData) {
	const time = String(formData.get('scheduledTime') ?? '').trim();
	const length = String(formData.get('durationMinutes') ?? '').trim();
	const block =
		time && length
			? {
					startTime: str(time, 'time', { max: 5, pattern: TIME_PATTERN }),
					durationMinutes: num(length, 'duration', { int: true, min: 1, max: 24 * 60 })
				}
			: null;
	return {
		has: formData.has('scheduledDate'),
		date: formData.get('scheduledDate'),
		time: block ? null : time || null,
		block
	};
}

/** The day a block made from this form lands on: the one given, or today. */
function blockDay(ctx: Ctx, date: FormDataEntryValue | null): string {
	const given = String(date ?? '').trim();
	return given
		? str(given, 'date', { max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ })
		: localOfInstant(ctx.now, ctx.tz).slice(0, 10);
}

/** Make the task the form describes, and its block when it has an hour and a length. */
export function createTodoFromForm(
	ctx: Ctx,
	formData: FormData,
	extra: Partial<TodoInput> = {}
): { id: number; blockDate?: string } {
	const when = whenFrom(formData);
	const fields = {
		title: formData.get('heading'),
		notes: formData.get('notes'),
		categoryId: formData.get('categoryId'),
		notebookId: formData.get('notebookId'),
		// `has` rather than `get`: a form with no tags box must leave the
		// labels alone, and one with an empty box must clear them.
		...(formData.has('tags') ? { tags: formData.get('tags') } : {}),
		scheduledDate: when.block ? null : when.date,
		scheduledTime: when.time,
		ratings: ratingsFromForm(formData),
		...attributesFrom(formData),
		...extra
	};
	if (!when.block) return { id: createTodo(ctx, fields) };
	const date = blockDay(ctx, when.date);
	const block = when.block;
	const id = db.transaction(() => {
		const made = createTodo(ctx, fields);
		const result = promoteTodo(ctx, { todoId: made, date, ...block });
		if (!result.ok) throw new ValidationError(result.message);
		return result.id;
	});
	return { id, blockDate: date };
}

/** Save the task the form describes — and make it a block, given an hour and a length. */
export function updateTodoFromForm(ctx: Ctx, formData: FormData): { blockDate?: string } {
	const id = Number(formData.get('id'));
	const when = whenFrom(formData);
	const fields = {
		title: formData.get('heading'),
		notes: formData.get('notes'),
		categoryId: formData.get('categoryId'),
		notebookId: formData.get('notebookId'),
		...(formData.has('tags') ? { tags: formData.get('tags') } : {}),
		// A form with no day field leaves the day alone.
		...(when.has && !when.block ? { scheduledDate: when.date, scheduledTime: when.time } : {}),
		ratings: ratingsFromForm(formData),
		...attributesFrom(formData)
	};
	if (!when.block) {
		updateTodo(ctx, id, fields);
		return {};
	}
	const date = blockDay(ctx, when.date);
	const block = when.block;
	db.transaction(() => {
		updateTodo(ctx, id, fields);
		const result = promoteTodo(ctx, { todoId: id, date, ...block });
		if (!result.ok) throw new ValidationError(result.message);
	});
	return { blockDate: date };
}

export const todoHandlers = {
	create: formAction((ctx, formData) => {
		/*
		 * The id comes back, so the toast can offer a way straight into the
		 * thing just made. Without it the only route to "say more about
		 * this" is finding the row again in a list that has just reordered.
		 */
		const made = createTodoFromForm(ctx, formData);
		return { success: true, ...made };
	}),

	update: formAction((ctx, formData) => {
		return { success: true, ...updateTodoFromForm(ctx, formData) };
	}),

	/**
	 * One attribute changed in place — the pencil in the ⓘ dialog. An empty
	 * value removes it.
	 */
	attribute: formAction((ctx, formData) => {
		setTodoAttribute(ctx, Number(formData.get('id')), formData.get('key'), formData.get('value'));
	}),

	/*
	 * A label on or off, and nothing else touched.
	 *
	 * `update` replaces the whole row, so putting one word on a task through
	 * it means sending the title, the notes, the notebook and every other
	 * label back unchanged — which is a dialog, not a press, and is wrong for
	 * the one beside the labels themselves. The same pair the MCP tool takes,
	 * over the same service function.
	 */
	tag: formAction((ctx, formData) => {
		tagTodo(ctx, Number(formData.get('id')), {
			add: formData.get('add'),
			remove: formData.get('remove')
		});
	}),

	/*
	 * The three ratings and nothing else — pressed on a card's bars and
	 * confirmed beside them, without the whole row going back through a form.
	 */
	rate: formAction((ctx, formData) => {
		setTodoRatings(ctx, Number(formData.get('id')), ratingsFromForm(formData));
	}),

	/*
	 * Two tasks the ratings cannot tell apart, the other way round — the
	 * arrows beside a tie. See `swapTiedTodos`.
	 */
	nudge: formAction((ctx, formData) => {
		swapTiedTodos(ctx, formData.get('id'), formData.get('withId'));
	}),

	/*
	 * The same verbs, over a selection.
	 *
	 * One action rather than four, because what differs between them is one
	 * word and the fields that word reads — and a route that had to mount
	 * `batchStatus`, `batchTag`, `batchNotebook` and `batchRemove` is four
	 * names for one idea in two places each. `batchTodos` is where the rule
	 * that matters lives: all of them or none.
	 */
	batch: formAction((ctx, formData) => {
		const verb = formData.get('do');
		if (!isBatchVerb(verb)) throw new ValidationError({ key: 'errors.todos.invalidBatch' });

		const count = batchTodos(ctx, verb, formData.getAll('id'), {
			status: formData.get('status'),
			add: formData.get('add'),
			remove: formData.get('remove'),
			notebookId: formData.get('notebookId')
		});
		return { success: true, count };
	}),

	/** Put one away, or take it back out. Neither done nor gone. */
	archive: formAction((ctx, formData) => {
		archiveTodo(ctx, Number(formData.get('id')), formData.get('away') !== 'false');
		return { success: true, action: 'archive' };
	}),

	setStatus: formAction((ctx, formData) => {
		setTodoStatus(ctx, Number(formData.get('id')), formData.get('status'));
	}),

	schedule: formAction((ctx, formData) => {
		scheduleTodo(ctx, Number(formData.get('id')), formData.get('scheduledDate'));
	}),

	remove: formAction((ctx, formData) => {
		deleteTodo(ctx, Number(formData.get('id')));
	}),

	delegate: formAction((ctx, formData) => {
		delegateTodo(ctx, Number(formData.get('id')), {
			date: formData.get('date'),
			startTime: formData.get('startTime'),
			durationMinutes: formData.get('durationMinutes'),
			mode: formData.get('mode'),
			categoryId: formData.get('categoryId'),
			activityId: formData.get('activityId'),
			remindLeadMinutes: formData.get('remindLeadMinutes')
		});
	})
};
