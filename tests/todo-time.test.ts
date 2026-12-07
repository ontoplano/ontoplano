/**
 * A task with an hour on its day, and the form that turns one into a block.
 *
 * Three shapes, one form: a day alone is the all-day row, a day and an hour is
 * still a task drawn at that hour, and an hour with a length is a block, which
 * is what a drag on the calendar makes — so the task leaves the list for the
 * plan.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeDatabase, OWNER, seedAccounts } from './helpers/db';

const database = makeDatabase();
seedAccounts(database.path);
afterAll(() => database.remove());

let todos: typeof import('../src/lib/services/todos');
let actions: typeof import('../src/lib/services/todo-actions');
let slots: typeof import('../src/lib/services/slots');
let ctx: { userId: string; now: Date; tz: string };

const TODAY = '2026-08-17';

beforeAll(async () => {
	todos = await import('../src/lib/services/todos');
	actions = await import('../src/lib/services/todo-actions');
	slots = await import('../src/lib/services/slots');
	ctx = { userId: OWNER, now: new Date(`${TODAY}T09:00:00Z`), tz: 'UTC' };
	// A block needs a category to wear; the form falls back to the first.
	const activities = await import('../src/lib/services/activities');
	activities.createCategory(ctx, { name: 'Work', color: '#1d4ed8' });
});

const byId = (id: number) => todos.listTodos(ctx).find((t) => t.id === id);
const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
};

describe('an hour on a task', () => {
	test('is kept beside its day', () => {
		const id = todos.createTodo(ctx, {
			title: 'ring the bank',
			scheduledDate: '2026-08-20',
			scheduledTime: '10:00'
		});
		expect(byId(id)).toMatchObject({ scheduledDate: '2026-08-20', scheduledTime: '10:00' });
	});

	test('with no day is today’s', () => {
		const id = todos.createTodo(ctx, { title: 'call back', scheduledTime: '15:30' });
		expect(byId(id)).toMatchObject({ scheduledDate: TODAY, scheduledTime: '15:30' });
	});

	test('is refused when it is not an hour', () => {
		expect(() =>
			todos.createTodo(ctx, { title: 'nonsense', scheduledDate: TODAY, scheduledTime: '25:00' })
		).toThrow();
	});

	test('stays on a new day, and goes with the day', () => {
		const id = todos.createTodo(ctx, {
			title: 'moving',
			scheduledDate: TODAY,
			scheduledTime: '08:00'
		});
		todos.scheduleTodo(ctx, id, '2026-08-21');
		expect(byId(id)).toMatchObject({ scheduledDate: '2026-08-21', scheduledTime: '08:00' });
		todos.scheduleTodo(ctx, id, null);
		expect(byId(id)).toMatchObject({ scheduledDate: null, scheduledTime: null });
	});

	test('is left alone by an edit that says nothing about the day', () => {
		const id = todos.createTodo(ctx, {
			title: 'untouched',
			scheduledDate: TODAY,
			scheduledTime: '11:00'
		});
		todos.updateTodo(ctx, id, { title: 'renamed' });
		expect(byId(id)).toMatchObject({ title: 'renamed', scheduledTime: '11:00' });
	});
});

describe('the task form', () => {
	test('moves a task to another day — an edit used to drop the day', () => {
		const { id } = actions.createTodoFromForm(ctx, form({ heading: 'some day' }));
		actions.updateTodoFromForm(
			ctx,
			form({ id: String(id), heading: 'some day', scheduledDate: '2026-08-22' })
		);
		expect(byId(id)?.scheduledDate).toBe('2026-08-22');
	});

	test('an hour alone keeps it a task', () => {
		const made = actions.createTodoFromForm(
			ctx,
			form({ heading: 'at ten', scheduledDate: TODAY, scheduledTime: '10:00' })
		);
		expect(made.blockDate).toBeUndefined();
		expect(byId(made.id)?.scheduledTime).toBe('10:00');
	});

	test('a length with no hour is not a block', () => {
		const made = actions.createTodoFromForm(
			ctx,
			form({ heading: 'how long', scheduledDate: TODAY, durationMinutes: '30' })
		);
		expect(made.blockDate).toBeUndefined();
		expect(byId(made.id)).toBeTruthy();
	});

	test('an hour and a length make a block, and the task leaves the list', () => {
		const { id } = actions.createTodoFromForm(ctx, form({ heading: 'write the report' }));
		const saved = actions.updateTodoFromForm(
			ctx,
			form({
				id: String(id),
				heading: 'write the report',
				scheduledDate: '2026-08-19',
				scheduledTime: '14:00',
				durationMinutes: '90'
			})
		);
		expect(saved.blockDate).toBe('2026-08-19');
		expect(byId(id)).toBeUndefined();
		const block = slots
			.listExceptionals(ctx, '2026-08-19', '2026-08-20')
			.find((one) => (one.label ?? '').startsWith('write the report'));
		expect(block).toMatchObject({ startTime: '14:00', durationMinutes: 90 });
	});

	test('a block made with no day is today’s', () => {
		const made = actions.createTodoFromForm(
			ctx,
			form({ heading: 'now-ish', scheduledTime: '16:00', durationMinutes: '30' })
		);
		expect(made.blockDate).toBe(TODAY);
	});
});
