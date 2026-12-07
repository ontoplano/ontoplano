import {
	type AnySQLiteColumn,
	blob,
	integer,
	real,
	sqliteTable,
	text,
	index,
	uniqueIndex,
	check
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { user } from './auth.schema.js';
import { MAIL_KIND_NAMES } from '../mail-kinds.js';
import { PROVIDER_IDS } from '../assistant-providers.js';

export const categories = sqliteTable(
	'categories',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		color: text('color').notNull().default('#6b7280'),
		colorLight: text('color_light').notNull().default('#f3f4f6')
	},
	(table) => [
		index('categories_user_idx').on(table.userId),
		uniqueIndex('categories_user_name_unique').on(table.userId, table.name)
	]
);

export const activities = sqliteTable(
	'activities',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		categoryId: integer('category_id')
			.notNull()
			.references(() => categories.id),
		description: text('description').default(''),
		color: text('color').default(''),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('activities_user_idx').on(table.userId),
		index('activities_category_idx').on(table.categoryId),
		index('activities_active_idx').on(table.active)
	]
);

export const recurringTasks = sqliteTable(
	'recurring_tasks',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		weekday: integer('weekday').notNull(), // 0=Mon … 6=Sun
		// How often this actually repeats. 'weekly' is every week on `weekday`;
		// see $lib/recurrence.ts for the other shapes. Anything unrecognised reads
		// as weekly, so a bad value degrades rather than hiding the slot.
		recurrence: text('recurrence').notNull().default('weekly'),
		startTime: text('start_time').notNull(), // HH:MM
		durationMinutes: integer('duration_minutes').notNull().default(60),
		mode: text('mode', { enum: ['category', 'activity', 'workout'] }).notNull(),
		categoryId: integer('category_id').references(() => categories.id),
		activityId: integer('activity_id').references(() => activities.id),
		label: text('label').default(''),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		/**
		 * How many minutes before this starts to be reminded, or null for not.
		 *
		 * On the block rather than on the occurrence, because that is where
		 * somebody says it: a reminder is a property of the thing being planned
		 * ("tell me ten minutes before gym"), not a separate object with a clock
		 * reading of its own. `generateForDate` turns it into a row in
		 * `reminders` for each occurrence as the occurrence appears.
		 */
		remindLeadMinutes: integer('remind_lead_minutes'),
		// How pressing, how appealing, how much it will take out of you, 1-5.
		// Nullable on purpose: forcing three numbers onto every task is how a
		// system stops being used by the second week. Columns rather than `meta`
		// JSON because the board sorts and filters on them.
		urgency: integer('urgency'),
		interest: integer('interest'),
		ease: integer('ease'),
		// The block's attributes: user-defined key/value pairs, opaque to
		// ontoplano and surfaced to plugins via the schedule API — e.g.
		// { "alarm": "true", "remind_min": "5" }. A JSON object of string→string.
		// See services/task-attributes.ts. Called `meta` until 0.184.
		attributes: text('attributes').notNull().default('{}'),
		// The subject this block belongs to, the same as a one-off's below.
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/**
		 * The recipe this block is for, when it is a meal.
		 *
		 * A meal is not a second kind of scheduling — it is a block on the same
		 * grid with something to cook attached, which is why the plan shows dinner
		 * next to deep work and why "what does this week need" is a join.
		 */
		recipeId: integer('recipe_id').references(() => recipes.id, { onDelete: 'set null' }),
		/** The workout this block is for — the same idea as recipeId one line up:
		 * a planned thing attached to a block. */
		workoutId: integer('workout_id').references(() => workouts.id, { onDelete: 'set null' }),

		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('slots_user_idx').on(table.userId),
		index('recurring_tasks_notebook_idx').on(table.notebookId),
		index('slots_weekday_idx').on(table.weekday),
		index('slots_weekday_time_idx').on(table.weekday, table.startTime),
		check('slots_urgency_range', sql`${table.urgency} IS NULL OR ${table.urgency} BETWEEN 0 AND 5`),
		check(
			'slots_interest_range',
			sql`${table.interest} IS NULL OR ${table.interest} BETWEEN 0 AND 5`
		),
		check('slots_ease_range', sql`${table.ease} IS NULL OR ${table.ease} BETWEEN 0 AND 5`),
		check('slots_weekday_range', sql`${table.weekday} >= 0 AND ${table.weekday} <= 6`),
		check(
			'slots_mode_category',
			sql`${table.mode} != 'category' OR ${table.categoryId} IS NOT NULL`
		),
		check(
			'slots_mode_activity',
			sql`${table.mode} != 'activity' OR ${table.activityId} IS NOT NULL`
		),
		check('slots_mode_workout', sql`${table.mode} != 'workout' OR ${table.workoutId} IS NOT NULL`)
	]
);

/**
 * One occurrence of a planned block on one date, with its own status.
 *
 * Exactly one of `slotId` / `exceptionalSlotId` is set: the first for an
 * occurrence of a recurring weekly slot, the second for a one-off. Before this
 * split, one-off blocks carried their own status columns and never produced an
 * instance, so every "what is on this date" question needed two queries and a
 * union — and the callers that forgot the second one were silently wrong.
 */
export const taskRecords = sqliteTable(
	'task_records',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		slotId: integer('slot_id').references(() => recurringTasks.id),
		exceptionalSlotId: integer('exceptional_slot_id').references(() => exceptionalTasks.id, {
			onDelete: 'cascade'
		}),
		scheduledAt: text('scheduled_at').notNull(), // ISO 8601
		// What state the task is in. These are the kanban columns.
		status: text('status', { enum: ['todo', 'doing', 'done', 'skipped'] })
			.notNull()
			.default('todo'),
		// When it happened relative to plan. Set only once something is done —
		// `delayed` and `early` used to be statuses, but both mean *done*, which
		// is why there was nothing for a board column to map onto.
		completedAt: text('completed_at'),
		notes: text('notes').default(''),
		resolvedActivityId: integer('resolved_activity_id').references(() => activities.id),
		durationOverride: integer('duration_override'),
		// What this one occurrence is, when it differs from what the block
		// usually is — "leg day" on a recurring gym block. Null means "whatever
		// the block says", the same as every other override here.
		labelOverride: text('label_override'),
		// Per-occurrence overrides of the block's ratings, exactly as
		// durationOverride overrides its length. Null means "inherit".
		urgencyOverride: integer('urgency_override'),
		interestOverride: integer('interest_override'),
		easeOverride: integer('ease_override'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('instances_user_idx').on(table.userId),
		index('instances_slot_idx').on(table.slotId),
		index('instances_exceptional_idx').on(table.exceptionalSlotId),
		index('instances_scheduled_idx').on(table.scheduledAt),
		index('instances_status_idx').on(table.status),
		index('instances_slot_scheduled_idx').on(table.slotId, table.scheduledAt),
		uniqueIndex('instances_exceptional_unique').on(table.exceptionalSlotId),
		check(
			'instance_has_exactly_one_source',
			sql`(${table.slotId} IS NULL) != (${table.exceptionalSlotId} IS NULL)`
		)
	]
);

// --- Diary ---

/**
 * A notebook is a subject you write against, with no deadline: a book you are
 * reading, a trip, a renovation.
 *
 * Deliberately not a goal — a goal is a commitment with a horizon and a verdict
 * at the end, and this has neither. It is a place to put things about one
 * subject, so it owns nothing: entries, todos and goals point at it, and
 * deleting one leaves all of them where they are.
 */
export const notebooks = sqliteTable(
	'notebooks',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		title: text('title').notNull(),
		/**
		 * Where it sits on the shelf, as a slash-separated path: `Home/Kitchen`.
		 *
		 * A folder is only a label for grouping. It holds nothing and is not a
		 * notebook, so it has no row of its own: it exists while a notebook
		 * names it. Empty means the top of the shelf — empty rather than null so
		 * the unique index below treats two top-level notebooks with one name as
		 * the clash they are.
		 */
		folder: text('folder').notNull().default(''),
		description: text('description').default(''),
		/**
		 * One picture, so a shelf of subjects is a shelf of things.
		 *
		 * The same shape a person has, for the same reason: one rather than a
		 * gallery, because this is what the notebook *is* and a second of the
		 * same thing answers no question the first did not. `set null` on
		 * delete, so removing the picture leaves the notebook — the opposite
		 * would be a way to lose a trip by tidying up a photograph.
		 */
		pictureId: integer('picture_id').references(() => media.id, { onDelete: 'set null' }),
		/**
		 * Labels a new note in this notebook starts with, comma separated.
		 *
		 * A notebook is a subject, and writing about one subject tends to
		 * carry the same few labels every time — typing them again on each
		 * note is the work the notebook was supposed to save. Stored as the
		 * text somebody typed rather than as rows in `diary_tags`: these are
		 * not a tagging, they are what the next tagging starts from, and a tag
		 * renamed elsewhere should not silently rewrite what this notebook
		 * suggests.
		 */
		defaultTags: text('default_tags').notNull().default(''),
		/**
		 * The category a new task filed here starts with.
		 *
		 * The same bargain the labels above make: a suggestion the form fills
		 * in, not a rule applied to what is already here. Null for none.
		 * Added by `ALTER TABLE`, which gives it no delete action, so deleting
		 * the category clears it in `deleteCategory`.
		 */
		categoryId: integer('category_id').references(() => categories.id),
		/**
		 * Opt-in, per notebook, by its owner: everybody on the owner's family
		 * plan can read it and write their own entries into it. The rows keep
		 * their writers' user_id — sharing widens who may look, never who owns.
		 */
		sharedWithFamily: integer('shared_with_family', { mode: 'boolean' }).notNull().default(false),
		/**
		 * What this notebook holds, as a comma-separated list of module ids.
		 *
		 * A subject accumulates more than writing — the renovation has tiles to
		 * buy, an account the payments leave from, invoices and a recipe for
		 * the kitchen it ends in. Each of those is a room already, and a module
		 * here is that room's rows seen from the subject. The ids and what they
		 * mean live in `$lib/notebook-modules`, which reads the same
		 * preferences the navbar does so a room put away account-wide does not
		 * reappear as a tab in here.
		 *
		 * Null means never written — a notebook made before this column, or one
		 * made since and left alone — and reads back as the default. The
		 * migration writes the old three onto everything that already existed
		 * rather than letting the new default take a Goals tab off a screen
		 * somebody was using.
		 */
		modules: text('modules'),
		// Closed rather than deleted: a finished trip should stop cluttering the
		// list without taking its entries' context with it.
		closedAt: text('closed_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('notebooks_user_idx').on(table.userId),
		uniqueIndex('notebooks_user_folder_title_unique').on(table.userId, table.folder, table.title)
	]
);

/**
 * The notebooks somebody keeps at the front of the shelf.
 *
 * A row per reader rather than a column on the notebook: a notebook shared into
 * the family is seen by several people, and which ones each of them reaches for
 * is their own answer. Deleting the notebook takes its stars with it.
 */
export const notebookFavourites = sqliteTable(
	'notebook_favourites',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		notebookId: integer('notebook_id')
			.notNull()
			.references(() => notebooks.id, { onDelete: 'cascade' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('notebook_favourites_user_idx').on(table.userId),
		index('notebook_favourites_notebook_idx').on(table.notebookId),
		uniqueIndex('notebook_favourites_unique').on(table.userId, table.notebookId)
	]
);

/**
 * People you know, and the entries that mention them.
 *
 * A person is a subject you accumulate a history about, which is what makes
 * them different from a tag: "everything I wrote that mentions Ana" is a page,
 * not a filter that happens to work.
 *
 * `entry_people` carries its own `user_id` (I1) so a mutation can be scoped in
 * its own WHERE rather than through a join.
 */
export const people = sqliteTable(
	'people',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		relationship: text('relationship', {
			enum: ['family', 'friend', 'partner', 'professional', 'other']
		})
			.notNull()
			.default('other'),
		/**
		 * The three things you actually look somebody up for.
		 *
		 * All optional, and stored as written rather than parsed: a phone number
		 * is a string in every country that has ever tried to make it a number,
		 * and a birthday you only know the day of ("14 March, no idea which
		 * year") is still worth keeping. YYYY-MM-DD where the year is known,
		 * --MM-DD where it is not, which is the shape vCard uses for the same
		 * reason.
		 */
		birthday: text('birthday'),
		/**
		 * Whether the birthday above is worth being interrupted for.
		 *
		 * On by default, because somebody who typed a birthday into an address
		 * book typed it in order to remember it. Off is for the birthdays you
		 * keep and do not celebrate — a colleague, an ex-landlord — and it is a
		 * per-person switch rather than one setting for all of them, since that
		 * is how the wish actually falls.
		 */
		remindOnBirthday: integer('remind_on_birthday', { mode: 'boolean' }).notNull().default(true),
		phone: text('phone'),
		email: text('email'),
		notes: text('notes').default(''),
		/**
		 * One picture, so a list of names is a list of faces.
		 *
		 * One rather than a gallery: this is a face, and a second one of the same
		 * person answers no question the first did not. `set null` on delete, so
		 * removing the picture leaves the person — the opposite would be a way to
		 * lose somebody by tidying up.
		 */
		pictureId: integer('picture_id').references(() => media.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('people_user_idx').on(table.userId),
		uniqueIndex('people_user_name_unique').on(table.userId, table.name)
	]
);

export const entryPeople = sqliteTable(
	'entry_people',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		entryId: integer('entry_id')
			.notNull()
			.references(() => diaryEntries.id, { onDelete: 'cascade' }),
		personId: integer('person_id')
			.notNull()
			.references(() => people.id, { onDelete: 'cascade' })
	},
	(table) => [
		index('entry_people_user_idx').on(table.userId),
		index('entry_people_entry_idx').on(table.entryId),
		index('entry_people_person_idx').on(table.personId),
		uniqueIndex('entry_people_unique').on(table.entryId, table.personId)
	]
);

export const diaryEntries = sqliteTable(
	'diary_entries',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		seq: integer('seq').notNull().default(0),
		/**
		 * The notebook's own numbering, for an entry that belongs to one.
		 *
		 * `seq` counts every piece of writing in the account, which is what the
		 * diary's `#12` references mean. A note inside a notebook is numbered by
		 * that notebook instead — the fourth note about the kitchen is #4, not
		 * #36 — so it is a second number rather than a different one. Null for
		 * anything with no notebook.
		 */
		notebookSeq: integer('notebook_seq'),
		/**
		 * The diary's own numbering, for an entry that belongs to no notebook.
		 *
		 * `seq` counts every piece of writing the account holds, notebook notes
		 * included, so a person on their thirtieth diary entry was looking at
		 * `#127`. This counts the diary alone, and it is what the diary draws
		 * and what a `#12` written there means.
		 *
		 * Allocated from a high-water mark like `seq`, never reused: a number in
		 * something written months ago has to keep meaning what it did. Null for
		 * a note that lives in a notebook — that one is numbered by its
		 * notebook.
		 */
		diarySeq: integer('diary_seq'),
		/**
		 * What the note is called, for a list you can read at a glance.
		 *
		 * Empty for a diary entry, which is a day's writing and has no name —
		 * and for notes written before this existed, where the list falls back
		 * to the first line. A notebook is a subject somebody keeps coming back
		 * to, and a column of first lines is not a table of contents.
		 */
		title: text('title').notNull().default(''),
		content: text('content').notNull(),
		forDate: text('for_date'),
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/**
		 * When it was put away, or null.
		 *
		 * Hidden rather than gone: the note stays where it is, keeps its number
		 * and its tags, and comes back unchanged. A notebook somebody has kept
		 * for a year holds notes that have stopped being interesting and are
		 * still not things to delete.
		 */
		archivedAt: text('archived_at'),
		/**
		 * When it was pinned, or null.
		 *
		 * A notebook is read oldest first, which is right for a subject being
		 * worked through and wrong for the two or three notes you come back to
		 * every time — the measurements, the account number, the thing the
		 * whole notebook is actually for. Pinned ones sit above the rest.
		 *
		 * A moment rather than a flag, so several pinned notes have an order
		 * among themselves: the most recently pinned leads, which is what
		 * pinning a fourth one means.
		 */
		pinnedAt: text('pinned_at'),
		/**
		 * The colour the note is drawn in, `#rrggbb`, or null for the plain one.
		 *
		 * Nullable rather than defaulted, for the reason a tag's is: most notes
		 * are not coloured, and a colour nobody chose is noise. The ink on it is
		 * worked out by the stylesheet from the face (`.pill-soft`), so this is
		 * the only thing stored.
		 */
		color: text('color'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('diary_entries_user_idx').on(table.userId),
		index('diary_entries_created_idx').on(table.createdAt),
		index('diary_entries_for_date_idx').on(table.forDate),
		index('diary_entries_notebook_idx').on(table.notebookId),
		uniqueIndex('diary_entries_user_seq_unique').on(table.userId, table.seq),
		// SQLite treats NULLs as distinct, so every entry outside a notebook is
		// exempt and the numbering inside one cannot collide.
		uniqueIndex('diary_entries_notebook_seq_unique').on(table.notebookId, table.notebookSeq)
	]
);

export const tags = sqliteTable(
	'tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		/*
		 * The colour the label wears, `#rrggbb`, or null for the ones nobody
		 * has chosen one for.
		 *
		 * Nullable rather than defaulted: a tag is created by being typed into
		 * a box, and handing every word somebody types a colour it did not ask
		 * for turns a list of labels into a bag of confetti. A tag with no
		 * colour is drawn as the plain chip it has always been; one with a
		 * colour is drawn as a `.pill` in it.
		 */
		color: text('color'),
		/*
		 * What the word means here, in the account's own terms.
		 *
		 * A tag is one word and a word is not always its own definition:
		 * `#short` on the shopping means low on something and `#short` on a
		 * note about a book means the book is. Whoever chose it knows; whoever
		 * reads it a year later does not, and neither does an assistant asked
		 * to label something the same way.
		 *
		 * Empty rather than null, because there is no difference worth keeping
		 * between a tag nobody described and one described as nothing.
		 */
		description: text('description').notNull().default('')
	},
	(table) => [
		index('tags_user_idx').on(table.userId),
		uniqueIndex('tags_user_name_unique').on(table.userId, table.name)
	]
);

export const diaryEntryTags = sqliteTable(
	'diary_entry_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		entryId: integer('entry_id')
			.notNull()
			.references(() => diaryEntries.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
		/*
		 * When this label went on — the same column the task join carries, and
		 * for the same reason: a note put into `ai-review` has to be findable
		 * by *when* it was put there, and the entry's own `updated_at` moves
		 * for every edit including the one being reviewed.
		 *
		 * Null on every row written before this column existed. An invented
		 * date would read as real.
		 */
		taggedAt: text('tagged_at')
	},
	(table) => [
		index('diary_entry_tags_user_idx').on(table.userId),
		index('diary_entry_tags_entry_idx').on(table.entryId),
		index('diary_entry_tags_tag_idx').on(table.tagId)
	]
);

// --- Habits ---

export const habits = sqliteTable(
	'habits',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		description: text('description').default(''),
		type: text('type', { enum: ['bad', 'good', 'neutral'] })
			.notNull()
			.default('bad'),
		scheduledDays: text('scheduled_days').default(''), // comma-separated weekday numbers (0=Mon..6=Sun), empty = every day
		/**
		 * The subject this belongs to, if it belongs to one.
		 *
		 * The same link notes, tasks and goals have had: pointed at rather than
		 * owned, so deleting the notebook leaves the habit exactly where it is
		 * and the room still lists it. A notebook is a second way of looking at
		 * these rows, never the place they live.
		 */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/**
		 * Put away: off the room and today's list, its history kept.
		 *
		 * A habit carries months of logged days, so stopping one is an archive
		 * rather than a delete — the delete is reachable from the archived list.
		 */
		archivedAt: text('archived_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('habits_user_idx').on(table.userId),
		index('habits_notebook_idx').on(table.notebookId)
	]
);

export const habitOccurrences = sqliteTable(
	'habit_occurrences',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		habitId: integer('habit_id')
			.notNull()
			.references(() => habits.id, { onDelete: 'cascade' }),
		date: text('date').notNull(), // YYYY-MM-DD
		notes: text('notes').default(''),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('habit_occurrences_user_idx').on(table.userId),
		index('habit_occurrences_habit_idx').on(table.habitId),
		index('habit_occurrences_date_idx').on(table.date)
		/*
		 * A day can hold more than one of these, and that is the point.
		 *
		 * There was a unique index here for a while, on (habit, date), put in
		 * to stop a double tap counting one day twice. It stopped rather more
		 * than that: a bad habit is a thing you count — three cigarettes on
		 * Tuesday is the answer somebody wants — and the heatmap has always
		 * shaded a day by how many times it was logged. One row per day made
		 * every square the same colour and the shading unreachable.
		 *
		 * The double tap is answered where it happens instead: once a day is
		 * logged, the card says so and the mark that logs it is not there to
		 * be pressed again. See `HabitCard`.
		 */
	]
);

// --- Planner: Suppressions, Exceptional Slots, Todos ---

export const suppressedSlots = sqliteTable(
	'suppressed_slots',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		date: text('date').notNull(), // YYYY-MM-DD
		slotId: integer('slot_id')
			.notNull()
			.references(() => recurringTasks.id, { onDelete: 'cascade' }),
		/**
		 * Set when this day was *moved* rather than skipped.
		 *
		 * A skip means "not happening today", and the grid keeps showing it
		 * greyed so it can be put back. A move means "happening, but there
		 * instead" — the replacement is what should be on screen, and leaving
		 * the original visible makes one block look like two.
		 */
		movedToId: integer('moved_to_id').references(() => exceptionalTasks.id, {
			onDelete: 'set null'
		})
	},
	(table) => [
		index('suppressed_slots_user_date_idx').on(table.userId, table.date),
		uniqueIndex('suppressed_slots_unique').on(table.userId, table.date, table.slotId)
	]
);

export const exceptionalTasks = sqliteTable(
	'exceptional_tasks',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		date: text('date').notNull(), // YYYY-MM-DD
		startTime: text('start_time').notNull(), // HH:MM
		durationMinutes: integer('duration_minutes').notNull().default(60),
		mode: text('mode', { enum: ['category', 'activity', 'workout'] }).notNull(),
		categoryId: integer('category_id').references(() => categories.id),
		activityId: integer('activity_id').references(() => activities.id),
		label: text('label').default(''),
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		/**
		 * How many minutes before this starts to be reminded, or null for not.
		 *
		 * On the block rather than on the occurrence, because that is where
		 * somebody says it: a reminder is a property of the thing being planned
		 * ("tell me ten minutes before gym"), not a separate object with a clock
		 * reading of its own. `generateForDate` turns it into a row in
		 * `reminders` for each occurrence as the occurrence appears.
		 */
		remindLeadMinutes: integer('remind_lead_minutes'),
		// Carried over when a todo is dragged onto the grid, so scheduling
		// something does not remove it from the subject it belongs to.
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		// How pressing, how appealing, how much it will take out of you. Nullable
		// on purpose: forcing three numbers onto every task is how a system stops
		// being used by the second week. Columns rather than `meta` JSON because
		// the board sorts and filters on them.
		urgency: integer('urgency'),
		interest: integer('interest'),
		ease: integer('ease'),
		/** See `recurring_tasks.attributes`. */
		attributes: text('attributes').notNull().default('{}'),

		/** The recipe this block is for, when it is a meal. See `recurring_tasks`. */
		recipeId: integer('recipe_id').references(() => recipes.id, { onDelete: 'set null' }),
		/** The workout this block is for — the same idea as recipeId one line up:
		 * a planned thing attached to a block. */
		workoutId: integer('workout_id').references(() => workouts.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('exceptional_tasks_user_date_idx').on(table.userId, table.date),
		index('exceptional_tasks_notebook_idx').on(table.notebookId),
		check(
			'exceptional_urgency_range',
			sql`${table.urgency} IS NULL OR ${table.urgency} BETWEEN 0 AND 5`
		),
		check(
			'exceptional_interest_range',
			sql`${table.interest} IS NULL OR ${table.interest} BETWEEN 0 AND 5`
		),
		check('exceptional_ease_range', sql`${table.ease} IS NULL OR ${table.ease} BETWEEN 0 AND 5`),
		check(
			'exceptional_mode_category',
			sql`${table.mode} != 'category' OR ${table.categoryId} IS NOT NULL`
		),
		check(
			'exceptional_mode_activity',
			sql`${table.mode} != 'activity' OR ${table.activityId} IS NOT NULL`
		),
		check(
			'exceptional_mode_workout',
			sql`${table.mode} != 'workout' OR ${table.workoutId} IS NOT NULL`
		)
	]
);

export const todoTasks = sqliteTable(
	'todo_tasks',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		title: text('title').notNull(),
		notes: text('notes').default(''),
		completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
		/*
		 * When it was last finished, which is not when it was last touched.
		 *
		 * `updatedAt` moves for a renamed title or a changed category, so a list
		 * ordered by "what have I just done" built out of it puts an edit above
		 * a completion. This is written the moment a task becomes done and
		 * cleared the moment it stops being one, so reopening something does not
		 * leave it sitting at the top of the finished work.
		 *
		 * Null for everything never done, which is most of them.
		 */
		completedAt: text('completed_at'),
		categoryId: integer('category_id').references(() => categories.id),
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/**
		 * This task's number inside its notebook, so a note can point at it.
		 *
		 * The same arrangement a note already has (`diary_entries.notebook_seq`):
		 * the fourth task about the kitchen is #4 rather than #312, because a
		 * reference somebody types by hand has to be a number they can see. It
		 * is written when the task is filed under a notebook — at creation, or
		 * the first time it is moved into one — and never reused, so `TASK:#4`
		 * cannot come to mean a different task later.
		 *
		 * Null for a task filed under nothing, which has nowhere to be fourth
		 * of.
		 */
		notebookSeq: integer('notebook_seq'),
		// A todo is a task without a date yet. Setting this is what "drag it onto
		// today" does — the same row acquires a day rather than being copied.
		scheduledDate: text('scheduled_date'),
		/**
		 * The hour it is meant for on that day, `HH:MM`, wall-clock — or null.
		 *
		 * A time without a length: "ring the bank at ten" is a task, not a
		 * block, until somebody says how long it takes. The calendar draws it
		 * as an hour that fades out at the bottom, because where it ends is the
		 * one thing nobody said. Given a duration too, it becomes a block and
		 * leaves the list (`promoteTodo`). Meaningless without `scheduledDate`,
		 * and cleared with it.
		 */
		scheduledTime: text('scheduled_time'),
		/**
		 * The block this task was delegated to, when it was.
		 *
		 * Delegating keeps the task in the list and puts a block on the plan, so
		 * it must not set `scheduledDate` — that would put the task on the day's
		 * board beside its own block, and carry it on as overdue afterwards. The
		 * card reads the day off the block instead, which follows the block when
		 * it moves and goes when it is deleted.
		 */
		delegatedSlotId: integer('delegated_slot_id').references(() => exceptionalTasks.id, {
			onDelete: 'set null'
		}),
		status: text('status', { enum: ['todo', 'doing', 'done', 'skipped'] })
			.notNull()
			.default('todo'),
		/*
		 * Put away, which is not the same as finished.
		 *
		 * Its own column rather than a fifth status, because it is a different
		 * question: a task can be archived and still not done, and coming back
		 * to it has to find it exactly as it was. A status would have had to
		 * remember what it used to be.
		 */
		archivedAt: text('archived_at'),
		sortOrder: integer('sort_order').notNull().default(0),
		// How pressing, how appealing, how much it will take out of you, 1-5.
		// Nullable on purpose: forcing three numbers onto every task is how a
		// system stops being used by the second week. Columns rather than `meta`
		// JSON because the board sorts and filters on them.
		urgency: integer('urgency'),
		interest: integer('interest'),
		ease: integer('ease'),
		/**
		 * The task's attributes, the same shape a block's are: a JSON object of
		 * string→string. Carried onto the block when the task is put on the
		 * plan, and back again when the block goes back to the list.
		 */
		attributes: text('attributes').notNull().default('{}'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('todo_tasks_user_idx').on(table.userId),
		index('todo_tasks_scheduled_idx').on(table.userId, table.scheduledDate),
		index('todo_tasks_notebook_idx').on(table.notebookId),
		uniqueIndex('todo_tasks_notebook_seq_unique').on(table.notebookId, table.notebookSeq),
		check('todos_urgency_range', sql`${table.urgency} IS NULL OR ${table.urgency} BETWEEN 0 AND 5`),
		check(
			'todos_interest_range',
			sql`${table.interest} IS NULL OR ${table.interest} BETWEEN 0 AND 5`
		),
		check('todos_ease_range', sql`${table.ease} IS NULL OR ${table.ease} BETWEEN 0 AND 5`)
	]
);

// --- Inventory: sections, and the things themselves ---

export const inventoryCategories = sqliteTable(
	'inventory_categories',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		/**
		 * Opt-in, per section, by its owner: everybody on the owner's family
		 * plan sees the section and its items, and can add, tick and remove
		 * items in it — one household, one list of what is out of milk.
		 */
		sharedWithFamily: integer('shared_with_family', { mode: 'boolean' }).notNull().default(false),
		/**
		 * Whether things in this category can be an ingredient.
		 *
		 * The category decides, not the item — otherwise every tin of tomatoes
		 * has to be marked by hand and the television has to be marked as not.
		 * Ticked once per category, in settings.
		 */
		isFood: integer('is_food', { mode: 'boolean' }).notNull().default(false),
		/** What the category wears on its cards, as `#rrggbb`. None is the neutral fallback. */
		color: text('color'),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('inventory_categories_user_idx').on(table.userId),
		uniqueIndex('inventory_categories_user_name_unique').on(table.userId, table.name)
	]
);

export const inventoryItems = sqliteTable(
	'inventory_items',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		type: text('type', { enum: ['someday', 'replenish'] }).notNull(),
		inventoryCategoryId: integer('inventory_category_id').references(() => inventoryCategories.id),
		notes: text('notes').default(''),
		/*
		 * How many you have, and how many you want to keep.
		 *
		 * "Do I have it" was a checkbox, which is the right question for a
		 * shopping list and the wrong one for a cupboard: two tins of tomatoes
		 * and none are both "unchecked" the moment you open the last one. `qty`
		 * is what is there and `idealQty` is what you keep — the list is what
		 * the second is bigger than the first.
		 *
		 * `bought` stays, stored and derived: `qty >= max(idealQty, 1)`. It is
		 * what the recipes' "already have", the API, the webhooks and an
		 * assistant's `tick_bought` all read, and none of them should have to
		 * learn arithmetic to answer the question they were asking.
		 */
		qty: integer('qty').notNull().default(0),
		idealQty: integer('ideal_qty').notNull().default(1),
		bought: integer('bought', { mode: 'boolean' }).notNull().default(false),
		boughtAt: text('bought_at'),
		/**
		 * The last known price, in the smallest unit of the account's currency.
		 *
		 * Not a truth — shops disagree and prices move — which is why the UI says
		 * "about" and offers to update it when something is ticked as bought.
		 * Null means nobody has said.
		 */
		priceCents: integer('price_cents'),
		// Inventory. Where this thing lives, when it is something you keep rather
		// than only something to buy; null for a pure shopping-list line.
		locationId: integer('location_id').references(() => locations.id, { onDelete: 'set null' }),
		// Its own fields, the KeePass way — a JSON object of string->string, opaque
		// to ontoplano: { "length": "5m", "kind": "tailor" }. Not every item shares
		// a shape, so the shape is the item's, not a column.
		attributes: text('attributes').notNull().default('{}'),
		snoozed: integer('snoozed', { mode: 'boolean' }).notNull().default(false),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/*
		 * What it looks like, when somebody has said — the same kind of row a
		 * face is. No `onDelete`: the migration that added it is the column's truth
		 * (drizzle generates an ALTER that cannot carry one), and nothing
		 * deletes a picture something still shows — `removeIfUnreferenced`
		 * asks the referrers, items among them.
		 */
		pictureId: integer('picture_id').references(() => media.id),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('inventory_items_user_idx').on(table.userId),
		index('inventory_items_type_idx').on(table.type),
		index('inventory_items_bought_idx').on(table.bought),
		check('inventory_items_qty_positive', sql`${table.qty} >= 0 AND ${table.idealQty} >= 0`),
		index('inventory_items_snoozed_idx').on(table.snoozed),
		index('inventory_items_category_idx').on(table.inventoryCategoryId),
		index('inventory_items_notebook_idx').on(table.notebookId)
	]
);

// --- Recipes ---

/**
 * Something you cook.
 *
 * The reason it is here rather than in a cookbook app is the loop it closes:
 * a recipe is put on a day like anything else, and what the week's meals need
 * minus what is already in the cupboard is the shopping list. A recipe on its
 * own is worth less than the fifth-best free cookbook; the link to the plan and
 * the list is the whole point.
 */
export const recipes = sqliteTable(
	'recipes',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		title: text('title').notNull(),
		/** Free text, rendered as Markdown like a diary entry. */
		method: text('method').notNull().default(''),
		notes: text('notes').default(''),
		servings: integer('servings'),
		minutes: integer('minutes'),
		/** Where it came from, when it was pasted from somewhere. */
		source: text('source').default(''),
		lastCookedAt: text('last_cooked_at'),
		archivedAt: text('archived_at'),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('recipes_user_idx').on(table.userId),
		index('recipes_notebook_idx').on(table.notebookId),
		check('recipes_servings_positive', sql`${table.servings} IS NULL OR ${table.servings} > 0`),
		check('recipes_minutes_positive', sql`${table.minutes} IS NULL OR ${table.minutes} > 0`)
	]
);

/**
 * A picture, kept in the same file as everything else.
 *
 * The bytes are a column here rather than a file in a directory beside the
 * database, and that is the deliberate half. What this app promises is that
 * your data is one SQLite file you can copy, export and walk away with; a media
 * directory makes it two things that have to travel together, and the backup
 * that took one of them and not the other looks exactly like a backup. Under a
 * megabyte a row SQLite reads a blob faster than the filesystem opens a file,
 * and the ceiling is the operator's (`[media] max_kilobytes`), so this cannot
 * quietly become the reason the file is unmanageable.
 *
 * `mime` is decided by the server from the bytes themselves, never from what
 * the browser said it was sending, and SVG is not on the list: it is a document
 * that can carry script, and it would be served from this app's own origin.
 */
export const media = sqliteTable(
	'media',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		mime: text('mime').notNull(),
		/** What the person's file was called. Shown; never used as a path. */
		filename: text('filename').notNull().default(''),
		alt: text('alt').notNull().default(''),
		/** Notes attached to a recording, including its transcription. */
		notes: text('notes').notNull().default(''),
		byteSize: integer('byte_size').notNull(),
		/**
		 * How long it plays, for the things that play.
		 *
		 * Null for a picture, and for a recording made before this column
		 * existed. It is stored because the containers `MediaRecorder` writes
		 * carry no duration of their own — the index that would say so is
		 * written last, and a stream stopped by a person never gets one — so a
		 * player handed one of these reports `Infinity` and races its head to
		 * the end of a bar that means nothing. The number is known at the
		 * moment the recording is made; asking the browser to work it back out
		 * afterwards, once per row in a list, is the expensive way to be wrong.
		 */
		seconds: integer('seconds'),
		bytes: blob('bytes', { mode: 'buffer' }).notNull(),
		/** The same picture twice is one row: see `sha256` in `services/media.ts`. */
		sha256: text('sha256').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('media_user_idx').on(table.userId),
		uniqueIndex('media_user_sha_unique').on(table.userId, table.sha256),
		check('media_size_positive', sql`${table.byteSize} > 0`)
	]
);

/**
 * Which pictures belong to which recipe, and which one is the recipe.
 *
 * An explicit join rather than a markdown reference — the way a notebook entry
 * carries its pictures — because these are not illustrations inside a text.
 * They are the recipe's own gallery: they have an order, one of them is the one
 * the list shows, and the number of them is capped.
 *
 * A partial unique index does the "one main" rule in the database rather than
 * in whichever code path happens to be setting it, so two mains cannot exist
 * even for a moment.
 */
export const recipeImages = sqliteTable(
	'recipe_images',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		recipeId: integer('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		mediaId: integer('media_id')
			.notNull()
			.references(() => media.id, { onDelete: 'cascade' }),
		position: integer('position').notNull().default(0),
		isMain: integer('is_main', { mode: 'boolean' }).notNull().default(false),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('recipe_images_user_idx').on(table.userId),
		index('recipe_images_recipe_idx').on(table.recipeId),
		uniqueIndex('recipe_images_once_unique').on(table.recipeId, table.mediaId),
		uniqueIndex('recipe_images_one_main_unique')
			.on(table.recipeId)
			.where(sql`is_main = 1`)
	]
);

/**
 * An ingredient: an inventory item, an amount, and how it is prepared.
 *
 * It points at `inventory_items` rather than holding a name of its own, which is
 * what makes "what does this week need" a join rather than a text-matching
 * problem. Writing a recipe therefore fills the shopping list as a side effect,
 * which is the only way any of this stays current.
 *
 * `unit` is free text and `quantity` is a plain number. No conversion: 100ml of
 * onion is not a thing, and a list that says "2 tbsp, 100 ml" is honest where a
 * total would be invented.
 */
export const recipeItems = sqliteTable(
	'recipe_items',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		recipeId: integer('recipe_id')
			.notNull()
			.references(() => recipes.id, { onDelete: 'cascade' }),
		itemId: integer('item_id')
			.notNull()
			.references(() => inventoryItems.id, { onDelete: 'cascade' }),
		quantity: real('quantity'),
		unit: text('unit').default(''),
		note: text('note').default(''),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('recipe_items_user_idx').on(table.userId),
		index('recipe_items_recipe_idx').on(table.recipeId),
		index('recipe_items_item_idx').on(table.itemId),
		uniqueIndex('recipe_items_unique').on(table.recipeId, table.itemId),
		check('recipe_items_quantity_positive', sql`${table.quantity} IS NULL OR ${table.quantity} > 0`)
	]
);

// --- Planning Schemes ---

export const planningSchemes = sqliteTable(
	'planning_schemes',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('schemes_user_idx').on(table.userId),
		uniqueIndex('schemes_user_name_unique').on(table.userId, table.name)
	]
);

export const schemeSlots = sqliteTable(
	'scheme_slots',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		schemeId: integer('scheme_id')
			.notNull()
			.references(() => planningSchemes.id, { onDelete: 'cascade' }),
		weekday: integer('weekday').notNull(),
		startTime: text('start_time').notNull(),
		durationMinutes: integer('duration_minutes').notNull().default(60),
		mode: text('mode', { enum: ['category', 'activity', 'workout'] }).notNull(),
		categoryId: integer('category_id').references(() => categories.id),
		activityId: integer('activity_id').references(() => activities.id),
		label: text('label').default(''),
		active: integer('active', { mode: 'boolean' }).notNull().default(true)
	},
	(table) => [
		index('scheme_slots_user_idx').on(table.userId),
		index('scheme_slots_scheme_idx').on(table.schemeId)
	]
);

export const userSettings = sqliteTable(
	'user_settings',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		key: text('key').notNull(),
		value: text('value').notNull()
	},
	(table) => [
		uniqueIndex('user_settings_user_key_unique').on(table.userId, table.key),
		index('user_settings_user_idx').on(table.userId)
	]
);

// --- Ideas ---

export const ideas = sqliteTable(
	'ideas',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		content: text('content').notNull(),
		isApplied: integer('is_applied', { mode: 'boolean' }).notNull().default(false),
		appliedNote: text('applied_note'),
		favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/** Its number inside its notebook, for `IDEA:#3` — see `todoTasks.notebookSeq`. */
		notebookSeq: integer('notebook_seq'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('ideas_user_idx').on(table.userId),
		index('ideas_notebook_idx').on(table.notebookId),
		uniqueIndex('ideas_notebook_seq_unique').on(table.notebookId, table.notebookSeq),
		index('ideas_created_idx').on(table.createdAt)
	]
);

/**
 * Which tags are on a task.
 *
 * The same account-wide vocabulary as everything else that is tagged: `tags`
 * holds one row per (account, name), and this is the join. A tag named once on
 * a diary entry is the same tag on a task, which is the whole reason the
 * vocabulary is not per-room.
 *
 * Tasks wanted them for a reason the other rooms did not have: several
 * assistants working the same list need a way to say which of them touched
 * what, and a label is how — `a1`, `done`, `blocked` — rather than a second
 * to-do written to stand for the first.
 */
export const todoTags = sqliteTable(
	'todo_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		todoId: integer('todo_id')
			.notNull()
			.references(() => todoTasks.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
		/*
		 * When this label went on.
		 *
		 * A join with no date cannot answer "what has been done since I last
		 * looked" — the todo's own `updated_at` moves for every edit, including
		 * one that has nothing to do with its labels. With this, a chip can say
		 * "3h ago", the list can be ordered by it, and a review queue can be
		 * read by age rather than by memory.
		 */
		taggedAt: text('tagged_at')
	},
	(table) => [
		index('todo_tags_user_idx').on(table.userId),
		index('todo_tags_todo_idx').on(table.todoId),
		index('todo_tags_tag_idx').on(table.tagId)
	]
);

/**
 * The same labels, on the two kinds of block.
 *
 * A task with no day is a `todo_task`; a thing that happens at a time is a
 * `recurring_task` or an `exceptional_task`. Labels belonged to the first
 * only, which made them a property of one shape of task rather than of a task
 * — so "everything about the move" could not include the three hours booked
 * for it.
 *
 * Both point at the one `tags` table: a word used on a todo is the same word
 * here, which is the whole reason there is a single vocabulary.
 */
export const recurringTaskTags = sqliteTable(
	'recurring_task_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		taskId: integer('task_id')
			.notNull()
			.references(() => recurringTasks.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
		taggedAt: text('tagged_at')
	},
	(table) => [
		index('recurring_task_tags_user_idx').on(table.userId),
		index('recurring_task_tags_task_idx').on(table.taskId),
		index('recurring_task_tags_tag_idx').on(table.tagId)
	]
);

export const exceptionalTaskTags = sqliteTable(
	'exceptional_task_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		taskId: integer('task_id')
			.notNull()
			.references(() => exceptionalTasks.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' }),
		taggedAt: text('tagged_at')
	},
	(table) => [
		index('exceptional_task_tags_user_idx').on(table.userId),
		index('exceptional_task_tags_task_idx').on(table.taskId),
		index('exceptional_task_tags_tag_idx').on(table.tagId)
	]
);

export const ideaTags = sqliteTable(
	'idea_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		ideaId: integer('idea_id')
			.notNull()
			.references(() => ideas.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(table) => [
		index('idea_tags_user_idx').on(table.userId),
		index('idea_tags_idea_idx').on(table.ideaId),
		index('idea_tags_tag_idx').on(table.tagId)
	]
);

// --- Billing ---

/**
 * What an account is entitled to, and why.
 *
 * One row per account, created when the trial starts. The provider's columns
 * are null on a self-hosted instance and on a trial, because neither involves
 * one; `provider_subscription_id` is what a webhook matches on.
 *
 * The row is the record of a commercial relationship rather than the account's
 * own data, but it is scoped by `user_id` like everything else and goes when
 * the account does — the provider keeps its own copy, which is the one a
 * dispute is settled with.
 */
export const subscriptions = sqliteTable(
	'subscriptions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		plan: text('plan', { enum: ['none', 'pro'] })
			.notNull()
			.default('none'),
		status: text('status', {
			enum: ['trialing', 'active', 'past_due', 'canceled', 'expired']
		})
			.notNull()
			.default('trialing'),
		provider: text('provider').notNull().default('none'),
		providerCustomerId: text('provider_customer_id'),
		providerSubscriptionId: text('provider_subscription_id'),
		/** When the current paid period ends, or when the trial does. */
		currentPeriodEnd: text('current_period_end'),
		trialEndsAt: text('trial_ends_at'),
		/** When the "your trial ends soon" mail went out, so it goes out once. */
		trialNoticeSentAt: text('trial_notice_sent_at'),
		/** Set when a cancellation is scheduled but the period is still running. */
		cancelAt: text('cancel_at'),
		/** Where the provider lets this customer manage their own card. */
		portalUrl: text('portal_url'),
		/**
		 * How many accounts this subscription covers, the payer included.
		 *
		 * One for the ordinary plan. A family plan is not a different product —
		 * it is the same subscription with a bigger number here, which is why
		 * there is no second entitlement model to keep in step.
		 */
		seats: integer('seats').notNull().default(1),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		uniqueIndex('subscriptions_user_unique').on(table.userId),
		index('subscriptions_provider_idx').on(table.providerSubscriptionId)
	]
);

/**
 * Who else is on somebody's plan.
 *
 * A family plan is one subscription paying for several accounts. Rather than
 * copying a subscription onto each of them — which would need keeping in step
 * with the provider five times over, and would leave four rows nobody is
 * paying for when the payer cancels — a member has no subscription of their
 * own and resolves through the payer's.
 *
 * Nothing is shared but the invoice. Two people on one plan see none of each
 * other's data, and the app has no notion of a shared week: the entitlement is
 * the only thing that crosses.
 */
export const planMembers = sqliteTable(
	'plan_members',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		/** Whose subscription pays for this seat. */
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id),
		/** The account the seat belongs to. */
		memberId: text('member_id')
			.notNull()
			.references(() => user.id),
		/**
		 * When the account agreed to it — null while it is only an offer.
		 *
		 * A payer typing an address must not be able to move somebody else's
		 * account onto their plan: being a member is a thing with consequences
		 * (their billing page becomes somebody else's, and the payer can take
		 * the seat away again), so it is something the other account says yes
		 * to. A pending row holds the seat and grants nothing.
		 *
		 * The exception is an account this payer had made for them a minute
		 * ago, which is accepted on creation: it never existed independently,
		 * so there is nobody to ask.
		 */
		acceptedAt: text('accepted_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('plan_members_owner_idx').on(table.ownerId),
		// One seat per account: being on two plans at once is a question with no
		// good answer, and the second payer would be paying for nothing.
		uniqueIndex('plan_members_member_unique').on(table.memberId)
	]
);

/**
 * Every checkout this instance has opened, and whether its result ever landed.
 *
 * The app used to learn about a payment in exactly one way: the provider's
 * webhook. When that stopped arriving — the destination was left pointing at a
 * hostname that had become a redirect, and the provider does not follow those —
 * somebody paid, got a receipt by mail, came back, and was shown the pay page
 * again. Nothing in the app knew a payment had happened, and the nightly
 * reconcile could not help either: it walks subscription rows, and the row is
 * what never got written.
 *
 * So the checkout is written down when it is opened, before the customer
 * leaves. Coming back, the app can ask the provider what became of THIS
 * transaction and act on the answer, and a sweep can do the same later for
 * anybody who closed the tab. The webhook stays the fast path; this is the
 * one that cannot go quiet.
 */
export const billingCheckouts = sqliteTable(
	'billing_checkouts',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		provider: text('provider').notNull(),
		/** The provider's id for the transaction this checkout is paying. */
		providerTransactionId: text('provider_transaction_id').notNull(),
		/** Set once the app has read the outcome and written it down. */
		settledAt: text('settled_at'),
		/**
		 * How the outcome was learnt: 'webhook' when the provider told us, and
		 * 'claim' when it did not and we had to ask. A row full of 'claim' means
		 * the webhook is broken, which is why it is recorded rather than inferred.
		 */
		settledBy: text('settled_by', { enum: ['webhook', 'claim'] }),
		/**
		 * When a webhook for this transaction arrived — set even if the claim
		 * path had already settled the row, because the alert's real question
		 * is "did the provider ever reach us", not "who wrote the row first".
		 * A customer who returns to the success page makes the claim win the
		 * race; that is not a broken webhook, and this is how the two are told
		 * apart.
		 */
		webhookSeenAt: text('webhook_seen_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('billing_checkouts_user_idx').on(table.userId),
		uniqueIndex('billing_checkouts_transaction_unique').on(table.providerTransactionId)
	]
);

/**
 * Every webhook the provider has sent, by its own id.
 *
 * Providers retry, and a retried "subscription cancelled" applied twice is
 * harmless while a retried "payment succeeded" is not. Storing the id is what
 * makes handling one exactly once possible.
 */
export const billingEvents = sqliteTable(
	'billing_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		provider: text('provider').notNull(),
		eventId: text('event_id').notNull(),
		eventType: text('event_type').notNull(),
		payload: text('payload').notNull(),
		/** Null until it has been applied; set when it has. */
		processedAt: text('processed_at'),
		error: text('error'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [uniqueIndex('billing_events_unique').on(table.provider, table.eventId)]
);

// --- Account history ---

/**
 * What happened to an account, and who did it.
 *
 * The events worth being able to answer for later: signing in, changing a
 * credential, changing a plan, exporting, being impersonated by an admin. The
 * subject is `user_id`; `actor_id` is who acted, which is the same person
 * unless an administrator did it on their behalf.
 *
 * It is the account's data and goes when the account does. A billing dispute
 * outlives that in the payment provider's own records, which is where a charge
 * is evidenced anyway.
 */
/**
 * What broke in somebody's browser, when they said we could hear about it.
 *
 * Kept for the administrator to look at, not for the account: this is
 * operational exhaust, and the person it happened to has no use for it. So the
 * account reference is nullable and is cleared rather than cascaded when an
 * account goes — a stack trace with no name on it is still a bug worth fixing,
 * and keeping the name would make this the account's data, which it is not.
 *
 * Swept to a ceiling on write (see services/client-errors.ts). A table nobody
 * prunes is a table that eats the disk of a box with 2GB free.
 */
export const clientErrors = sqliteTable(
	'client_errors',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		/** Null once the account it happened to has been deleted. */
		userId: text('user_id'),
		message: text('message').notNull(),
		url: text('url'),
		stack: text('stack'),
		/** Which browser, as it described itself. Nothing is inferred from it. */
		userAgent: text('user_agent'),
		/**
		 * Which build produced it — the version and the commit, as one string.
		 *
		 * Taken from the running instance rather than sent by the page: the
		 * server knows what it is running and a client could be a tab left open
		 * across a deploy. The version alone would not do it, because the
		 * version is not bumped per commit, so "0.183.0" names a dozen builds.
		 *
		 * Null for a report written before this column existed.
		 */
		build: text('build'),
		/*
		 * A crash the app noticed, or a bug somebody sat down and reported.
		 *
		 * The same table because they are the same thing to whoever reads them
		 * — something is wrong, here is where and for whom — and the same
		 * dismiss deals with both. Not the same consent: a crash report is
		 * collected only where it was allowed, and a report is somebody typing
		 * it and pressing send, which is consent by construction.
		 */
		kind: text('kind', { enum: ['crash', 'report', 'suggestion'] })
			.notNull()
			.default('crash'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [index('client_errors_created_idx').on(table.createdAt)]
);

export const auditEvents = sqliteTable(
	'audit_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		/**
		 * Null for a deletion the account did to itself: the row is disowned
		 * rather than deleted when the account goes (see `deleteAccount`), and
		 * the address it was about lives on in `detail`.
		 */
		userId: text('user_id').references(() => user.id),
		/** Null when the account acted for itself. */
		actorId: text('actor_id'),
		event: text('event').notNull(),
		/** A JSON object of whatever the event needs to be legible later. */
		detail: text('detail').notNull().default('{}'),
		ip: text('ip'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('audit_events_user_idx').on(table.userId),
		index('audit_events_created_idx').on(table.createdAt)
	]
);

/**
 * What an assistant did, kept where the person can read it.
 *
 * Every MCP write answers with the state it replaced, but that answer goes to
 * whoever holds the transcript — and the person whose data it is has no
 * transcript. This is their copy: one row per write, with the `before` the
 * protocol layer read, so a bad call can be seen and, when it deleted
 * something, put back.
 *
 * `tokenId` names the api_tokens row without a foreign key on purpose: tokens
 * are revoked rather than deleted today, and the log must outlive whatever
 * happens to the credential that wrote it.
 */
export const assistantCalls = sqliteTable(
	'assistant_calls',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		tokenId: integer('token_id'),
		tool: text('tool').notNull(),
		/** The call's arguments, as JSON — enough to read the row back later. */
		args: text('args').notNull().default('{}'),
		/** The subject as it was, as JSON. Null for a create: nothing was there. */
		before: text('before'),
		/** Whether the call removed a row for good — the ones Put it back offers. */
		destroyed: integer('destroyed', { mode: 'boolean' }).notNull().default(false),
		/**
		 * What the call made or changed, as a kind from `$lib/object-links` and
		 * its id — the new row's for a create. Text, because a block's id is
		 * `slot:12`. Null where a call names no one thing.
		 */
		subjectKind: text('subject_kind'),
		subjectId: text('subject_id'),
		/** When Put it back recreated what this deleted, so it is offered once. */
		restoredAt: text('restored_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [index('assistant_calls_user_idx').on(table.userId, table.id)]
);

/**
 * A create an assistant may send twice, and the answer the first one got.
 *
 * An assistant that loses the answer to "add a task" — a timeout, a dropped
 * connection — cannot tell whether the task was made, and sending it again
 * makes two. A call that carries a `requestId` is recorded here with its
 * answer, so the same id sent again within the window is answered from this
 * row instead of being run. `fingerprint` is the tool and its arguments: the
 * same id with a different call is refused rather than answered with
 * something that was not asked for.
 */
export const requestReplays = sqliteTable(
	'request_replays',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		requestId: text('request_id').notNull(),
		tool: text('tool').notNull(),
		fingerprint: text('fingerprint').notNull(),
		/** The answer's structured content, as JSON. */
		answer: text('answer').notNull(),
		createdAt: text('created_at').notNull()
	},
	(table) => [
		uniqueIndex('request_replays_user_request_unique').on(table.userId, table.requestId),
		index('request_replays_user_created_idx').on(table.userId, table.createdAt)
	]
);

// --- Instance: invitations ---

/**
 * An invitation to create an account here.
 *
 * Instance data, not account data: it belongs to whoever runs the server, and
 * it outlives the account that issued it. That is why `created_by` and
 * `used_by` are plain ids with no foreign key — an invite must not stop an
 * account from being deleted, and a used invite is a record of what happened
 * rather than a link to somebody.
 */
export const invites = sqliteTable(
	'invites',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		code: text('code').notNull(),
		note: text('note').default(''),
		createdBy: text('created_by').notNull(),
		expiresAt: text('expires_at'),
		/**
		 * How long what the invitation hands over lasts, as an instant.
		 *
		 * Two different clocks live on this row and confusing them is the whole
		 * reason for this comment. `expires_at` is the code's own life — after it,
		 * the code no longer works. This is the life of what the code hands over:
		 * the account runs until this moment, then it lapses like any other.
		 *
		 * Null is the alpha invitation: no end date and no billing
		 * anywhere in its interface, until the operator says otherwise.
		 */
		grantsUntil: text('grants_until'),
		usedAt: text('used_at'),
		usedBy: text('used_by'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [uniqueIndex('invites_code_unique').on(table.code)]
);

// --- Plugin platform: API tokens ---
//
// Tokens are how external apps (scripts, phone apps, future plugins) talk to
// ontoplano. Only the SHA-256 hash is stored — the plaintext is shown once at
// creation and is unrecoverable afterwards. `scopes` is a comma-separated list
// of scope slugs; see `$lib/server/services/tokens.ts` for the vocabulary.

export const apiTokens = sqliteTable(
	'api_tokens',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		tokenHash: text('token_hash').notNull(),
		prefix: text('prefix').notNull(), // first chars, shown in the UI to identify a token
		/*
		 * The one kind of token that is kept in the clear, and why.
		 *
		 * Every other token is a hash: shown once, never recoverable, because a
		 * stolen database must not be a set of working keys. A calendar link is
		 * different in what it can do — read the plan, and nothing else — and
		 * different in how it is used: it lives in a URL pasted into a calendar
		 * app, and "set it up on the phone, then want it on the laptop a
		 * fortnight later" is the ordinary case rather than the careless one.
		 * Storing that one address so it can be shown again costs a blast radius
		 * of "can read your plan", which anybody holding the database has anyway.
		 *
		 * Null for every token that is not a calendar link.
		 */
		plaintext: text('plaintext'),
		scopes: text('scopes').notNull().default(''),
		/*
		 * The one thing this key may work on, where it is pinned to one.
		 *
		 * Scopes say what a key may do to the account; these two say which row
		 * it may do it to — "this notebook, and everything filed under it".
		 * Null for an ordinary key, which reaches the whole account within its
		 * scopes. The kind is a name from the table in `mcp/confinement.ts` and
		 * never a string off a request; the id is resolved against what the
		 * owner could list at the moment they made the key.
		 */
		confinedKind: text('confined_kind'),
		confinedId: integer('confined_id'),
		lastUsedAt: text('last_used_at'),
		expiresAt: text('expires_at'),
		revokedAt: text('revoked_at'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		uniqueIndex('api_tokens_hash_unique').on(table.tokenHash),
		index('api_tokens_user_idx').on(table.userId)
	]
);

/**
 * A home-screen widget showing one tab of one notebook.
 *
 * The phone holds a key and nothing else; what the widget shows — which
 * notebook, which tab, narrowed how and in which order — lives here, so it can
 * be changed from any screen and the phone picks it up on its next refresh.
 * The key it reads with is its own, confined to the notebook and granted the
 * one read that tab needs; revoking it disconnects the widget, and deleting
 * the widget revokes it.
 */
export const phoneWidgets = sqliteTable(
	'phone_widgets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		tokenId: integer('token_id')
			.notNull()
			.references(() => apiTokens.id, { onDelete: 'cascade' }),
		notebookId: integer('notebook_id')
			.notNull()
			.references(() => notebooks.id, { onDelete: 'cascade' }),
		/** A key of `WIDGET_SECTIONS` in `$lib/notebook-widget`. */
		section: text('section').notNull(),
		status: text('status').notNull(),
		sortBy: text('sort_by').notNull(),
		direction: text('direction', { enum: ['asc', 'desc'] }).notNull(),
		tag: text('tag'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		index('phone_widgets_user_idx').on(table.userId),
		uniqueIndex('phone_widgets_token_unique').on(table.tokenId)
	]
);

/**
 * The key the in-app chat calls a model provider with.
 *
 * One per account, replaced rather than accumulated: the chat speaks to one
 * provider at a time, and a second key is a new answer to the same question.
 *
 * Stored in the clear, unlike our own tokens, because it has to be: an API
 * token of ours authenticates somebody to us, so a hash is enough to check it
 * — but this key authenticates us to somebody else, and only the key itself
 * can be sent. The blast radius of a stolen database gaining it is "can spend
 * this person's model credits", which is why the settings screen shows the
 * prefix and never the key again.
 */
export const modelProviderKeys = sqliteTable(
	'model_provider_keys',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		provider: text('provider', { enum: PROVIDER_IDS }).notNull(),
		key: text('key').notNull(),
		prefix: text('prefix').notNull(), // first chars, shown in the UI in place of the key
		/* Which model to ask for; null means the provider's default in
		 * `assistant-providers.ts`. */
		model: text('model'),
		/* Only Ollama's to change — where that machine listens. */
		baseUrl: text('base_url'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [uniqueIndex('model_provider_keys_user_unique').on(table.userId)]
);

/**
 * The clients that asked to connect, and the codes they are mid-handshake on.
 *
 * An assistant used to need a key pasted into a config file, which is the step
 * most people never finish: they paste the instance address into Claude or
 * ChatGPT, it asks for a key, and that is where it ends. So the instance
 * speaks OAuth as well — the client registers itself, the person is shown a
 * consent screen on their own instance and says yes, and what comes out the
 * other end is an ordinary `api_tokens` row. Nothing downstream knows the
 * difference, which is the point: one kind of key, one revoke button.
 *
 * A client is nobody's: registration happens before anybody has signed in, and
 * the same "Claude" row serves every account that connects with it. What is
 * per-account is the token the flow ends in.
 */
export const oauthClients = sqliteTable(
	'oauth_clients',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		clientId: text('client_id').notNull(),
		/** What the consent screen calls it. The client's own claim about itself. */
		name: text('name').notNull(),
		/** Where a code may be sent, as JSON. Matched whole, never by prefix. */
		redirectUris: text('redirect_uris').notNull(),
		/** What it says it is, for somebody reading the list later. */
		uri: text('uri'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [uniqueIndex('oauth_clients_client_id_unique').on(table.clientId)]
);

/**
 * One authorization code, hashed, single-use and short-lived.
 *
 * Hashed for the same reason a token is: a stolen database must not be a set
 * of working codes. `used_at` rather than a delete, so a code replayed inside
 * its five minutes is a refusal we can see rather than a silent second token.
 */
export const oauthCodes = sqliteTable(
	'oauth_codes',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		codeHash: text('code_hash').notNull(),
		clientId: text('client_id').notNull(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** What the person agreed to, comma-joined, as `api_tokens` stores them. */
		scopes: text('scopes').notNull().default(''),
		/** PKCE, S256 only — the verifier's hash, never the verifier. */
		codeChallenge: text('code_challenge').notNull(),
		/** The one this code may be redeemed against, checked again at the token door. */
		redirectUri: text('redirect_uri').notNull(),
		/** What the client said it wanted a token for (RFC 8707), where it said. */
		resource: text('resource'),
		expiresAt: text('expires_at').notNull(),
		usedAt: text('used_at'),
		createdAt: text('created_at').notNull()
	},
	(table) => [
		uniqueIndex('oauth_codes_hash_unique').on(table.codeHash),
		index('oauth_codes_user_idx').on(table.userId)
	]
);

/**
 * Webhook subscriptions — the other half of the plugin platform.
 *
 * Streams let an external program push data in; this lets one hear about
 * things happening, without running any code inside the process. A
 * subscription is an address, the events it wants, and a secret the delivery
 * is signed with so the receiver can check it is really us.
 */
export const webhookSubscriptions = sqliteTable(
	'webhook_subscriptions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		url: text('url').notNull(),
		/** Comma-separated event names from services/webhooks.ts. */
		events: text('events').notNull(),
		/** Plaintext by necessity: deliveries are signed with it. */
		secret: text('secret').notNull(),
		lastDeliveryAt: text('last_delivery_at'),
		lastStatus: integer('last_status'),
		failCount: integer('fail_count').notNull().default(0),
		/** Set when consecutive failures give up on the address. */
		disabledAt: text('disabled_at'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [index('webhook_subscriptions_user_idx').on(table.userId)]
);

// --- Plugin platform: data streams ---
//
// A "plugin" that produces data (a smart scale, a sleep tracker, a script)
// declares a stream and pushes points to it. Ontoplano renders streams with
// built-in generic renderers — producers never ship frontend code.

export const dataStreams = sqliteTable(
	'data_streams',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		slug: text('slug').notNull(), // 'scale.weight'
		name: text('name').notNull(),
		source: text('source').notNull(), // producing app, e.g. 'scale'
		kind: text('kind', { enum: ['measurement', 'event', 'counter', 'state'] }).notNull(),
		unit: text('unit').notNull().default(''),
		display: text('display', {
			enum: ['line_chart', 'calendar_heatmap', 'latest_value', 'bar_chart', 'list']
		})
			.notNull()
			.default('list'),
		config: text('config').notNull().default('{}'),
		showOnDashboard: integer('show_on_dashboard', { mode: 'boolean' }).notNull().default(false),
		// How many days of points to keep. Null keeps everything; the sweep in
		// services/streams.ts deletes what is past this, nightly and on push.
		retentionDays: integer('retention_days'),
		archivedAt: text('archived_at'),
		createdAt: text('created_at').notNull(),
		updatedAt: text('updated_at').notNull()
	},
	(table) => [
		uniqueIndex('data_streams_user_slug_unique').on(table.userId, table.slug),
		index('data_streams_user_idx').on(table.userId)
	]
);

export const dataPoints = sqliteTable(
	'data_points',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		streamId: integer('stream_id')
			.notNull()
			.references(() => dataStreams.id, { onDelete: 'cascade' }),
		// Producer-supplied stable id. The unique index below is the entire
		// idempotency story: a phone retrying a lost request must not duplicate.
		externalId: text('external_id').notNull(),
		at: text('at').notNull(), // UTC ISO-8601 instant, with Z
		localDate: text('local_date').notNull(), // YYYY-MM-DD, civil date in the user's zone
		valueNum: real('value_num'),
		valueText: text('value_text'),
		meta: text('meta').notNull().default('{}'),
		createdAt: text('created_at').notNull()
	},
	(table) => [
		uniqueIndex('data_points_stream_external_unique').on(table.streamId, table.externalId),
		index('data_points_stream_at_idx').on(table.streamId, table.at),
		index('data_points_user_idx').on(table.userId),
		index('data_points_stream_local_date_idx').on(table.streamId, table.localDate)
	]
);

export * from './auth.schema.js';

// --- Goals -------------------------------------------------------------------

/**
 * An area of life a goal belongs to: fitness, study, money, and whatever else
 * the user names. Seeded empty — the point of "manage life like a business" is
 * that the chart of accounts is yours.
 */
export const goalAreas = sqliteTable(
	'goal_areas',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		color: text('color').notNull().default('#6b7280'),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('goal_areas_user_idx').on(table.userId),
		uniqueIndex('goal_areas_user_name_unique').on(table.userId, table.name)
	]
);

/**
 * A goal at some horizon, optionally hanging off a larger one.
 *
 * `parentId` is what makes a year decompose into quarters and a quarter into
 * weeks, rather than leaving six unrelated lists. `periodStart` anchors the
 * goal to a specific week or quarter, so "read 12 books" in 2026 and the same
 * goal in 2027 are different rows with their own progress.
 *
 * What a goal is measured by lives in `goal_targets` beside it, not in a column
 * here: one goal often requires several things at once — three talks given and
 * five books read — and a single number cannot hold that. A goal with no
 * measures is "do the thing", which is plenty of them.
 */
export const goals = sqliteTable(
	'goals',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		areaId: integer('area_id').references(() => goalAreas.id, { onDelete: 'set null' }),
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		/** Its number inside its notebook, for `GOAL:#3` — see `todoTasks.notebookSeq`. */
		notebookSeq: integer('notebook_seq'),
		parentId: integer('parent_id'),
		title: text('title').notNull(),
		notes: text('notes').default(''),
		horizon: text('horizon', {
			enum: ['day', 'week', 'month', 'quarter', 'semester', 'year']
		}).notNull(),
		periodStart: text('period_start').notNull(), // YYYY-MM-DD, first day of the period
		status: text('status', { enum: ['open', 'achieved', 'missed', 'abandoned'] })
			.notNull()
			.default('open'),
		outcome: text('outcome').default(''),
		closedAt: text('closed_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('goals_user_idx').on(table.userId),
		index('goals_period_idx').on(table.userId, table.horizon, table.periodStart),
		index('goals_parent_idx').on(table.parentId),
		index('goals_area_idx').on(table.areaId),
		index('goals_notebook_idx').on(table.notebookId),
		uniqueIndex('goals_notebook_seq_unique').on(table.notebookId, table.notebookSeq)
	]
);

/**
 * One thing a goal is measured by: how much of it, and how much so far.
 *
 * A goal can require several at once — "get the band going" is three songs
 * recorded and five gigs played — so each measure is its own row and the goal
 * is as far along as its measures are on average. `unit` names what is being
 * counted, which is what makes two measures on one goal tell each other apart.
 */
export const goalTargets = sqliteTable(
	'goal_targets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		goalId: integer('goal_id')
			.notNull()
			.references(() => goals.id, { onDelete: 'cascade' }),
		targetValue: real('target_value').notNull(),
		currentValue: real('current_value').notNull().default(0),
		unit: text('unit').notNull().default(''),
		/*
		 * Whether this is counted or measured.
		 *
		 * Twelve books and 21.1 kilometres are both numbers, and the difference
		 * decides what the screen should offer: a thing you count gets a plus
		 * and a minus, because you finish one book at a time and reaching for a
		 * keyboard to turn 3 into 4 is absurd. A thing you measure gets a field,
		 * because 14.6 is not two presses away from anything.
		 *
		 * Stored rather than guessed from the value: a distance goal standing at
		 * exactly 14 is still a distance, and would sprout arrows for a day.
		 */
		whole: integer('whole', { mode: 'boolean' }).notNull().default(true),
		/**
		 * A workout measure this target counts, or null for one kept by hand.
		 *
		 * "Run 100 km this quarter" is a number the register already holds:
		 * every session that recorded `ran` has an amount against it, and
		 * adding them up inside the goal's period is the answer. Typing the
		 * same total into a goal by hand is asking somebody to keep two copies
		 * of one fact.
		 *
		 * The activity's own word, not an id, because that is what a measure
		 * is: `workout_measures.activity` is free text somebody typed, and the
		 * whole register is grouped by it. Renaming what you call a thing
		 * therefore stops the old goal counting — which is the honest outcome,
		 * since the old sessions still say the old word.
		 *
		 * When it is set, `current_value` is not read: the sum is.
		 */
		measureActivity: text('measure_activity'),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('goal_targets_user_idx').on(table.userId),
		index('goal_targets_goal_idx').on(table.goalId),
		check('goal_targets_positive', sql`${table.targetValue} > 0`)
	]
);

/**
 * Which tasks count towards a goal.
 *
 * A goal linked to tasks has progress that is a real number — how many of the
 * committed occurrences got done — rather than a self-report. Both kinds of
 * task can be linked, and exactly one column is set, the same shape
 * task_records itself uses.
 */
export const goalLinks = sqliteTable(
	'goal_links',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		goalId: integer('goal_id')
			.notNull()
			.references(() => goals.id, { onDelete: 'cascade' }),
		slotId: integer('slot_id').references(() => recurringTasks.id, { onDelete: 'cascade' }),
		todoId: integer('todo_id').references(() => todoTasks.id, { onDelete: 'cascade' }),
		activityId: integer('activity_id').references(() => activities.id, { onDelete: 'cascade' })
	},
	(table) => [
		index('goal_links_user_idx').on(table.userId),
		index('goal_links_goal_idx').on(table.goalId),
		check(
			'goal_link_has_exactly_one_target',
			sql`(CASE WHEN ${table.slotId} IS NULL THEN 0 ELSE 1 END) + (CASE WHEN ${table.todoId} IS NULL THEN 0 ELSE 1 END) + (CASE WHEN ${table.activityId} IS NULL THEN 0 ELSE 1 END) = 1`
		)
	]
);

/**
 * What happened to a goal, in the order it happened.
 *
 * A measure kept only the number it stands at now, and a goal only whether it
 * is open — so a goal finished in March said nothing of how it got there, and
 * there was no line to draw. Each typed number, each closing or reopening and
 * each note somebody writes afterwards is one row here, the way a habit keeps
 * its days and a workout its sessions.
 *
 * `kind` says which: `progress` carries the measure and the number it was set
 * to, `status` the status it moved to (and the outcome said with it, in
 * `note`), `note` only words.
 */
export const goalEvents = sqliteTable(
	'goal_events',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		goalId: integer('goal_id')
			.notNull()
			.references(() => goals.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['progress', 'status', 'note'] }).notNull(),
		targetId: integer('target_id').references(() => goalTargets.id, { onDelete: 'set null' }),
		value: real('value'),
		status: text('status', { enum: ['open', 'achieved', 'missed', 'abandoned'] }),
		note: text('note').notNull().default(''),
		at: text('at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('goal_events_user_idx').on(table.userId),
		index('goal_events_goal_idx').on(table.goalId, table.at)
	]
);

// --- Dashboard -----------------------------------------------------------------

/**
 * Quotes the user wants to see on their dashboard.
 *
 * One is shown per day, picked deterministically from the date so it does not
 * change every time the page is refreshed — a quote that flickers is noise, and
 * one that holds for a day can actually land.
 */
export const quotes = sqliteTable(
	'quotes',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		text: text('text').notNull(),
		author: text('author').default(''),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [index('quotes_user_idx').on(table.userId)]
);

/**
 * Three wins for a day.
 *
 * Previously these were written into the diary as text, which made them
 * unreportable — you could read last Tuesday's wins but never count them. Their
 * own table means a streak or a monthly tally is a query rather than a parse.
 */
export const dailyWins = sqliteTable(
	'daily_wins',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		forDate: text('for_date').notNull(), // YYYY-MM-DD
		position: integer('position').notNull(), // 1-based, so "win 2" stays win 2
		content: text('content').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('daily_wins_user_date_idx').on(table.userId, table.forDate),
		uniqueIndex('daily_wins_slot_unique').on(table.userId, table.forDate, table.position)
	]
);

/**
 * A calendar somebody else controls.
 *
 * A plan that ignores the calendar you do not control is fiction: the meetings
 * happen whether or not this app knows about them. Read-only and one-way on
 * purpose — every calendar worth subscribing to publishes an `.ics` (Google
 * calls it the "secret address in iCal format"), which means no OAuth, no
 * tokens to keep safe, and nobody in the path but the server already hosting
 * the calendar.
 *
 * The file itself is kept rather than the events it contains. It is a few
 * hundred kilobytes at most, expanding it is cheap, and a second copy of
 * somebody else's calendar in our own tables would be a second thing to keep
 * correct.
 */
export const calendarFeeds = sqliteTable(
	'calendar_feeds',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		url: text('url').notNull(),
		/** Drawn in this, so two calendars are told apart at a glance. */
		color: text('color').notNull().default('#6b7280'),
		/** The last file fetched, whole. Null until the first successful fetch. */
		body: text('body'),
		fetchedAt: text('fetched_at'),
		/** What went wrong last time, shown on the page rather than swallowed. */
		lastError: text('last_error'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [index('calendar_feeds_user_idx').on(table.userId)]
);

/**
 * A nudge at a time.
 *
 * The app only helps on the days you remember to open it, which is why most
 * people who try a planner stop in week two. A reminder is the one thing that
 * reaches out rather than waiting to be visited.
 *
 * Deliberately a row rather than a rule on the block: a rule would have to be
 * evaluated everywhere, and a row can be delivered by anything with the
 * database — the page you have open, or the push delivery job while the app
 * is closed, with nobody else in the path.
 */
export const reminders = sqliteTable(
	'reminders',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		/** What it is about. `free` is a reminder that is only itself. */
		subjectKind: text('subject_kind', {
			enum: ['instance', 'todo', 'free', 'person', 'review', 'bill', 'day']
		})
			.notNull()
			.default('free'),
		subjectId: integer('subject_id'),
		/**
		 * Wall-clock, like `task_records.scheduled_at` — not an instant.
		 *
		 * "Remind me at ten to nine" means ten to nine wherever you are, and a
		 * reminder that shifts by an hour because you flew somewhere is a reminder
		 * that is wrong. Compared against the local time in the account's zone.
		 */
		remindAt: text('remind_at').notNull(),
		message: text('message').notNull(),
		/** Set the moment something showed it to somebody, so nothing fires twice. */
		deliveredAt: text('delivered_at'),
		/**
		 * Set when it was pushed to a device, which is a different question.
		 *
		 * `delivered_at` means "an open page has put this on screen"; this means
		 * "it left the server for somebody's phone". Two stamps because the two
		 * channels must not consume each other: a reminder that reached a locked
		 * phone at 08:50 should still be on the planner when the laptop is opened
		 * at nine, and a card dismissed on the laptop should not cause the phone
		 * to be pushed the same thing again an hour later.
		 */
		pushedAt: text('pushed_at'),
		/** Set when the person acknowledged it. */
		dismissedAt: text('dismissed_at'),
		/**
		 * Whether this one makes a noise, overriding what its kind does.
		 *
		 * Null means "whatever this kind of reminder does" — the ordinary case.
		 * An alarm set for one morning says so on its own row, because it is not
		 * a statement about every free reminder ever.
		 */
		audible: integer('audible', { mode: 'boolean' }),
		/** Which sound. Null with `audible` is the one the app ships with. */
		ringtoneId: integer('ringtone_id').references(() => ringtones.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('reminders_user_idx').on(table.userId),
		// The delivery query is "mine, due, undelivered", and it runs every minute.
		index('reminders_due_idx').on(table.userId, table.deliveredAt, table.remindAt),
		index('reminders_subject_idx').on(table.subjectKind, table.subjectId),
		// What the clock asks: the earliest thing not yet sent, per account.
		index('reminders_pending_idx').on(table.userId, table.pushedAt, table.remindAt)
	]
);

/**
 * A sound somebody uploaded, kept in the database.
 *
 * Rows rather than files on disk because this app is one process and one
 * sqlite file: a backup that restores the database and not somebody's uploads
 * is a backup that lies. Ten each at 300 KB is three megabytes an account at
 * the very worst, which is less than one of the pictures already in here.
 */
export const ringtones = sqliteTable(
	'ringtones',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		mime: text('mime').notNull(),
		bytes: integer('bytes').notNull(),
		data: blob('data').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('ringtones_user_idx').on(table.userId),
		uniqueIndex('ringtones_user_name_unique').on(table.userId, table.name)
	]
);

/**
 * "Remind me this long before", said once for many blocks.
 *
 * A rule hangs off an activity, a category or a tag — every block of it gets
 * the reminder — or off one block, as that block's second, third, … lead (its
 * first is still `remind_lead_minutes`). Every rule that applies to an
 * occurrence writes its own reminder row; two that land on the same minute are
 * one row, since a reminder is keyed by what it is about and when.
 *
 * `target_id` points at a different table per kind, so it is not a foreign key.
 * A rule whose target is deleted matches nothing again — those ids are
 * autoincrement and never reused — and `listRules` does not show it.
 */
export const reminderRules = sqliteTable(
	'reminder_rules',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		targetKind: text('target_kind', {
			enum: ['activity', 'category', 'tag', 'slot', 'oneoff']
		}).notNull(),
		targetId: integer('target_id').notNull(),
		/** Minutes before the start. Up to ten years; see `MAX_LEAD_MINUTES`. */
		leadMinutes: integer('lead_minutes').notNull(),
		createdAt: text('created_at').notNull()
	},
	(table) => [
		index('reminder_rules_user_idx').on(table.userId),
		uniqueIndex('reminder_rules_unique').on(
			table.userId,
			table.targetKind,
			table.targetId,
			table.leadMinutes
		),
		check('reminder_rules_lead_check', sql`${table.leadMinutes} >= 0`)
	]
);

/**
 * What each kind of reminder sounds like.
 *
 * No row means silent, which is what every account starts as: a notification
 * you did not ask to hear is an interruption, and an app that makes a noise
 * the first time you use it is an app you turn the sound off in and never turn
 * back on.
 */
export const reminderSounds = sqliteTable(
	'reminder_sounds',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		/** `instance`, `todo`, `free`, `person`, `review`, `bill`. */
		kind: text('kind').notNull(),
		ringtoneId: integer('ringtone_id').references(() => ringtones.id, { onDelete: 'set null' }),
		audible: integer('audible', { mode: 'boolean' }).notNull().default(false),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [uniqueIndex('reminder_sounds_user_kind_unique').on(table.userId, table.kind)]
);

/**
 * One browser that has agreed to be interrupted.
 *
 * A row per device per browser, not per account: somebody granting permission
 * on a laptop has said nothing about their phone, and revoking it on one must
 * not silence the other. The endpoint is the address the push service gave us
 * and it is what identifies the row — the same browser re-subscribing hands
 * back the same endpoint, so an upsert on it is what keeps this table from
 * growing a row per visit.
 *
 * ## What the keys are, and what they are not
 *
 * `p256dh` and `auth` are the browser's half of an encryption pair. Everything
 * sent through the push service is encrypted with them before it leaves here,
 * so the relay — Mozilla's, Google's, Apple's — carries ciphertext it cannot
 * read. They are not credentials for anything of ours: somebody holding this
 * table can push notifications at these browsers and learn nothing about the
 * accounts behind them.
 *
 * ## Failures are counted, not ignored
 *
 * A subscription dies quietly: the browser is uninstalled, the permission
 * revoked, the phone reset. The push service then answers 404 or 410 for that
 * endpoint forever, and those two delete the row on the spot. Anything else
 * increments `failures`, and a row that has failed enough times running is
 * dropped — an endpoint that is permanently broken but retried every minute is
 * a request every minute, for years.
 */
export const pushSubscriptions = sqliteTable(
	'push_subscriptions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** The push service's address for this browser. Unique: it is the identity. */
		endpoint: text('endpoint').notNull(),
		/** The browser's public key, base64url. */
		p256dh: text('p256dh').notNull(),
		/** The browser's auth secret, base64url. */
		auth: text('auth').notNull(),
		/** Only so somebody can tell their own devices apart when revoking one. */
		label: text('label'),
		/** Consecutive failures. Any success resets it; enough of them drops the row. */
		failures: integer('failures').notNull().default(0),
		lastPushAt: text('last_push_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('push_subscriptions_user_idx').on(table.userId),
		uniqueIndex('push_subscriptions_endpoint_idx').on(table.endpoint)
	]
);

/**
 * What the app has said to somebody, kept so they can read it again.
 *
 * A push is a thing that happens once. It arrives on whichever device was
 * awake, it is swiped away by somebody clearing a lock screen, and then it is
 * gone — so "what did it tell me while I was out" had no answer at all. This
 * is that answer: every notification the app sends is written here on its way
 * out, and the app can show them.
 *
 * Written at the one place that sends them, so a new kind of notification
 * arrives here without anybody remembering to add it — see `pushToUser`.
 *
 * `read_at` rather than a flag, because when somebody saw a thing is worth
 * more than whether they did, and "unread" is `read_at is null`.
 */
export const sentNotifications = sqliteTable(
	'sent_notifications',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		body: text('body').notNull().default(''),
		/** Where it goes when opened. Relative, so any host it is read on works. */
		url: text('url'),
		/** Which switch in Settings turned it on, for grouping and for filtering. */
		kind: text('kind').notNull().default(''),
		readAt: text('read_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('sent_notifications_user_idx').on(table.userId),
		// The list is newest first and the unread count reads the same rows.
		index('sent_notifications_unread_idx').on(table.userId, table.readAt)
	]
);

/**
 * What something cost, when you bought it.
 *
 * `inventory_items.price_cents` is a *last known* price — useful for "what will
 * this shop cost" and useless for anything over time, because it is overwritten.
 * A row per purchase is the other question: milk has gone from 1.20 to 1.60
 * this year, and nobody else's app will tell you that.
 *
 * Written only when somebody actually says what they paid. A price nobody
 * confirmed is a guess, and a chart built out of guesses is worse than no
 * chart.
 */
export const pricePoints = sqliteTable(
	'price_points',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		itemId: integer('item_id')
			.notNull()
			.references(() => inventoryItems.id, { onDelete: 'cascade' }),
		priceCents: integer('price_cents').notNull(),
		/** The day it was bought, not the instant it was typed in. */
		forDate: text('for_date').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('price_points_user_item_idx').on(table.userId, table.itemId),
		index('price_points_date_idx').on(table.forDate)
	]
);

/**
 * What a week came to.
 *
 * The planner has always held the numbers and nothing ever asked anyone
 * to look at them, which is the difference between a tracker and a habit. A
 * review is written once per week and is the only thing in the app that is
 * *about* a stretch of time rather than a moment in it.
 *
 * Three lines, positioned like the daily wins, because a page that offers a
 * blank textarea for "how was your week" gets used twice.
 */
export const weeklyReviews = sqliteTable(
	'weekly_reviews',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		// YYYY-MM-DD, the day this account's week begins on — Monday unless it
		// has said otherwise. `0085` re-keyed the rows that predate that.
		weekStart: text('week_start').notNull(),
		position: integer('position').notNull(), // 1-based, so "line 2" stays line 2
		content: text('content').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('weekly_reviews_user_week_idx').on(table.userId, table.weekStart),
		uniqueIndex('weekly_reviews_slot_unique').on(table.userId, table.weekStart, table.position)
	]
);

// --- Plugin manifests -----------------------------------------------------------

/**
 * What a plugin says about itself.
 *
 * A task block's attributes are deliberately open — any key is accepted, so a
 * plugin can invent its own vocabulary without a schema change. The cost is
 * that the keys arrive anonymous: `hard_alarm` next to `location` with nothing saying which
 * program reads which, or what happens if you set it.
 *
 * A manifest is a plugin declaring, through the API and with its own token,
 * which keys it understands. The editor then shows provenance — "used by the
 * alarm app" — instead of a list that looks arbitrary.
 *
 * Per-user rather than global: one person's copy of a plugin may be a version
 * behind another's, and a manifest is a claim by an installation, not a fact
 * about the world.
 */
export const pluginManifests = sqliteTable(
	'plugin_manifests',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Matches data_streams.source, so a plugin is one name across both. */
		source: text('source').notNull(),
		name: text('name').notNull(),
		description: text('description').default(''),
		homepage: text('homepage').default(''),
		/**
		 * The keys this plugin reads, as JSON:
		 * [{ key, description, example }]. Stored as a blob because it is the
		 * plugin's vocabulary, not ours — validated on the way in, never joined on.
		 *
		 * `attributeKeys` in the API since 0.184; the column kept its old name.
		 */
		metaKeys: text('meta_keys').notNull().default('[]'),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		uniqueIndex('plugin_manifests_user_source_unique').on(table.userId, table.source),
		index('plugin_manifests_user_idx').on(table.userId)
	]
);

// --- Instance: outbound mail that could not be sent ---

/**
 * Every mail the app failed to deliver, so a broken mailer is a visible,
 * retryable fact instead of a silence. `/healthz` counts the open rows as a
 * warning (which is what the off-box watchers alert on) and `/admin` lists
 * them. A row resolves when a later send to the same address for the same
 * kind succeeds, when a retry succeeds, or when an administrator dismisses it.
 *
 * The body is stored only for mail worth re-sending later (the trial notice).
 * Auth mail — verification, reset, address change — carries links that expire
 * within the hour, so those rows record the failure and nothing else; the fix
 * is a fresh request, not a replay.
 */
export const mailFailures = sqliteTable(
	'mail_failures',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		// From `$lib/mail-kinds`, so a new kind of mail cannot be storable without
		// also being nameable in the list on /admin. Text either way in SQLite —
		// the enum is drizzle's, so no migration follows from adding one.
		kind: text('kind', { enum: MAIL_KIND_NAMES }).notNull(),
		toEmail: text('to_email').notNull(),
		subject: text('subject').notNull(),
		/** What sending reported, trimmed — shown verbatim on /admin. */
		error: text('error').notNull(),
		attempts: integer('attempts').notNull().default(1),
		bodyText: text('body_text'),
		bodyHtml: text('body_html'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		lastAttemptAt: text('last_attempt_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		resolvedAt: text('resolved_at')
	},
	(table) => [index('mail_failures_open_idx').on(table.resolvedAt)]
);

/**
 * People who asked to be told when this changes.
 *
 * Not accounts, and deliberately nothing like one: an address, whether it has
 * been confirmed, and a token. Nobody here can sign in, and no row is joined to
 * a `user` — somebody who subscribed and later signed up is two unrelated
 * facts, which is the correct relationship between "wants the newsletter" and
 * "has an account".
 *
 * ## Why the app holds this at all
 *
 * Every other way of reaching somebody who liked this — a subreddit, a feed
 * ranking, a search position — is rented, and the day the algorithm changes the
 * audience is gone. An address somebody handed over is the one channel nobody
 * else can take away. The alternative was a hosted list, which means a third
 * party in the path for the one asset that is supposed to be un-take-away-able.
 *
 * It is off unless the instance turns it on: a self-hosted install has no
 * newsletter to send and this table stays empty forever, which is right.
 *
 * ## Double opt-in, and why the token outlives the confirmation
 *
 * A row is created unconfirmed and stays that way until its link is followed —
 * so typing somebody else's address into the form subscribes nobody. The same
 * token is what the unsubscribe link in every issue carries, which is why it is
 * not cleared on confirmation: a way in that becomes no way out is the thing
 * that gets a domain filed as spam.
 */
export const subscribers = sqliteTable(
	'subscribers',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		/** Lower-cased on the way in, so one address cannot be two rows. */
		email: text('email').notNull().unique(),
		/** Confirms this address, and later unsubscribes it. Never reissued. */
		token: text('token').notNull().unique(),
		/** Where the form was. Nothing personal — 'site', 'app'. */
		source: text('source').notNull().default('site'),
		confirmedAt: text('confirmed_at'),
		unsubscribedAt: text('unsubscribed_at'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [index('subscribers_confirmed_idx').on(table.confirmedAt)]
);

/**
 * What has been sent to that list, so nothing is sent twice.
 *
 * One row per issue, keyed by the version it announced. The release runs from
 * a make target that can be re-run — a publish that failed at step six is
 * meant to be started again — and the one step nobody wants repeated is the
 * one that puts mail in two hundred inboxes. This is what makes "already sent"
 * a fact the second run can read.
 *
 * It keeps the subject and the count rather than the body: the body is the
 * release notes, which are in the repository under that version anyway, and
 * storing a copy would be a second answer to what was said.
 */
export const newsletterIssues = sqliteTable('newsletter_issues', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	/** The release this announced — `0.176.10`, matching package.json. */
	version: text('version').notNull().unique(),
	subject: text('subject').notNull(),
	/** How many addresses it actually reached. */
	sent: integer('sent').notNull().default(0),
	/** How many refused, so a partial send is visible rather than implied. */
	failed: integer('failed').notNull().default(0),
	sentAt: text('sent_at')
		.notNull()
		.default(sql`(CURRENT_TIMESTAMP)`)
});

// --- Finance: Bills ---
//
// A bill is money expected to go out on a rhythm — rent, a subscription, the
// water. Distinct from `billing_*`, which is Paddle taking money in; this is
// the person's own outgoings, and it reuses `categories` and links to `goals`
// like every other room. Marking one paid writes a `bill_payments` row that
// records what was actually paid, which may differ from what was expected —
// and that gap is the seed the rest of a finance section measures from.

export const bills = sqliteTable(
	'bills',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		// Minor units (cents), because money in a float is a bug waiting for a
		// rounding. The currency is the person's, resolved in the service from a
		// setting rather than hardcoded — null means "the account's default".
		amountExpected: integer('amount_expected').notNull().default(0),
		currency: text('currency'),
		/**
		 * When it falls due, read against the rhythm.
		 *
		 * Monthly: the day of the month, 1-28, so it is real in February too.
		 * Weekly: the weekday, 1-7 from Monday — "the rent is due Fridays".
		 * Yearly: the day of the month, with `dueMonth` saying which month.
		 * One column rather than three, because it answers one question and a
		 * bill only ever has one rhythm.
		 */
		dueDay: integer('due_day'),
		/** The month a yearly bill falls in, 1-12. Null for any other rhythm. */
		dueMonth: integer('due_month'),
		// How many days before the due day it should appear on the week.
		//
		// The due day is the LAST day it can be paid; most bills want paying
		// before that. This is that lead, so "rent, due the 5th, pay it on the
		// 2nd" is one number rather than a second date to keep in step.
		payLeadDays: integer('pay_lead_days').notNull().default(0),
		/**
		 * Paid without anybody doing anything — a subscription on a card, a
		 * direct debit. It asks for nothing: no reminder, no block on the
		 * week. Its payments are still written, on the due day, so the history
		 * says what the money did.
		 */
		automatic: integer('automatic', { mode: 'boolean' }).notNull().default(false),
		/**
		 * The last civil date automatic payments were written up to.
		 *
		 * A mark rather than a scan from the beginning, so a payment somebody
		 * undid is not written back the next time the page is opened, and a bill
		 * made automatic today does not invent months of history before it.
		 * Null when the bill is not automatic.
		 */
		settledThrough: text('settled_through'),
		/**
		 * Which way the money moves. Income is recorded exactly the way bills
		 * are — a name, an expected amount, a rhythm, a payment per period —
		 * so it is the same table with the sign named rather than implied.
		 * 'out' is a bill; 'in' is income.
		 */
		flow: text('flow', { enum: ['in', 'out'] })
			.notNull()
			.default('out'),
		rhythm: text('rhythm', { enum: ['weekly', 'monthly', 'yearly', 'once'] })
			.notNull()
			.default('monthly'),
		categoryId: integer('category_id').references(() => categories.id),
		// Bills link to goals like everything else — "clear the card" is a goal
		// its payments move toward.
		goalId: integer('goal_id').references(() => goals.id, { onDelete: 'set null' }),
		notes: text('notes').default(''),
		// A bill that is no longer paid is archived, not deleted: its history is
		// the point, and deleting it would take the payments with it.
		active: integer('active', { mode: 'boolean' }).notNull().default(true),
		sortOrder: integer('sort_order').notNull().default(0),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('bills_user_idx').on(table.userId),
		index('bills_active_idx').on(table.userId, table.active),
		index('bills_notebook_idx').on(table.notebookId),
		check('bills_rhythm_dueday', sql`${table.dueDay} IS NULL OR ${table.dueDay} BETWEEN 1 AND 28`),
		check(
			'bills_rhythm_duemonth',
			sql`${table.dueMonth} IS NULL OR ${table.dueMonth} BETWEEN 1 AND 12`
		)
	]
);

export const billPayments = sqliteTable(
	'bill_payments',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		billId: integer('bill_id')
			.notNull()
			.references(() => bills.id, { onDelete: 'cascade' }),
		// Which occurrence this settles: 'YYYY-MM' for a monthly bill, 'YYYY'
		// for a yearly one, the pay date for a one-off. One payment per period,
		// so paying twice corrects the first rather than doubling it.
		period: text('period').notNull(),
		// What was expected when it was paid, snapshotted — the bill's expected
		// amount can change later, and the gap is measured against what was
		// actually asked at the time.
		amountExpected: integer('amount_expected').notNull().default(0),
		amountPaid: integer('amount_paid').notNull().default(0),
		/**
		 * What happened to the period: paid, or skipped on purpose — the gym
		 * frozen for a month, a holiday with no cleaner. A skip is a row of its
		 * own so the period reads as settled rather than overdue, and it pays
		 * nothing: `amount_paid` is 0 and it is left out of every sum.
		 */
		status: text('status', { enum: ['paid', 'skipped'] })
			.notNull()
			.default('paid'),
		/** Written by the app on the due day of an automatic bill, not by a person. */
		automatic: integer('automatic', { mode: 'boolean' }).notNull().default(false),
		/*
		 * The line on a statement this payment actually is, when there is one.
		 *
		 * A bill marked paid by hand is somebody saying so; a bill attached to a
		 * movement is the bank saying so, and the amount comes from the bank
		 * rather than from what was expected. Nullable because both are real:
		 * cash, a transfer that has not landed yet, a bill paid from an account
		 * this instance does not import.
		 *
		 * `set null` on delete: deleting an imported line should not silently
		 * un-pay a bill, only forget which line it was.
		 */
		movementId: integer('movement_id').references(() => financeTransactions.id, {
			onDelete: 'set null'
		}),
		currency: text('currency'),
		paidAt: text('paid_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		notes: text('notes').default(''),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('bill_payments_user_idx').on(table.userId),
		index('bill_payments_bill_idx').on(table.billId),
		uniqueIndex('bill_payments_bill_period_unique').on(table.billId, table.period)
	]
);

// --- Finance: ledgers and statements ---

/**
 * A ledger is one place money moves through: a current account, a credit
 * card, a wallet.
 *
 * Transactions belong to one, which is what makes "the card's month" and
 * "the account's month" separate questions with separate answers. The
 * default parser is a convenience only — it preselects the export format
 * when importing into this ledger, and any other can be chosen instead.
 */
export const ledgers = sqliteTable(
	'ledgers',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		kind: text('kind', { enum: ['bank', 'card', 'cash', 'other'] })
			.notNull()
			.default('bank'),
		/** A parser key like 'nubank:conta_corrente'. Null means "ask every time". */
		defaultParser: text('default_parser'),
		currency: text('currency'),
		/** Balance immediately before the first movement on openingOn; no date means no coverage. */
		openingMinor: integer('opening_minor').notNull().default(0),
		openingOn: text('opening_on'),
		sortOrder: integer('sort_order').notNull().default(0),
		archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('ledgers_user_idx').on(table.userId),
		index('ledgers_notebook_idx').on(table.notebookId),
		uniqueIndex('ledgers_user_name_unique').on(table.userId, table.name)
	]
);

/** A statement observation, not a balancing movement. Corrections never rewrite history. */
export const financeBalanceChecks = sqliteTable(
	'finance_balance_checks',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		ledgerId: integer('ledger_id')
			.notNull()
			.references(() => ledgers.id, { onDelete: 'cascade' }),
		asOf: text('as_of').notNull(),
		observedMinor: integer('observed_minor').notNull(),
		note: text('note'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		uniqueIndex('finance_balance_checks_user_ledger_date_unique').on(
			table.userId,
			table.ledgerId,
			table.asOf
		)
	]
);

/** A monthly category ceiling is a plan, never a bank movement or funded reserve. */
export const financeBudgets = sqliteTable(
	'finance_budgets',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		month: text('month').notNull(),
		category: text('category').notNull(),
		currency: text('currency').notNull(),
		amountMinor: integer('amount_minor').notNull(),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		uniqueIndex('finance_budgets_bucket_unique').on(
			table.userId,
			table.month,
			table.category,
			table.currency
		),
		check(
			'finance_budgets_amount_check',
			sql`typeof(${table.amountMinor}) = 'integer' and ${table.amountMinor} between 0 and 9007199254740991`
		),
		check(
			'finance_budgets_month_check',
			sql`${table.month} glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]' and substr(${table.month}, 6, 2) between '01' and '12'`
		)
	]
);

/** A stock, not a bank movement: custody, debt or an earmark in one currency. */
export const financeCommitments = sqliteTable(
	'finance_commitments',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		kind: text('kind', { enum: ['custody', 'payable', 'receivable', 'reserve'] }).notNull(),
		name: text('name').notNull(),
		personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
		currency: text('currency').notNull(),
		openingMinor: integer('opening_minor').notNull().default(0),
		notes: text('notes').notNull().default(''),
		status: text('status', { enum: ['open', 'settled', 'archived'] })
			.notNull()
			.default('open'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('finance_commitments_user_idx').on(table.userId, table.status),
		check(
			'finance_commitments_kind_check',
			sql`${table.kind} in ('custody','payable','receivable','reserve')`
		),
		check(
			'finance_commitments_status_check',
			sql`${table.status} in ('open','settled','archived')`
		),
		check(
			'finance_commitments_opening_check',
			sql`typeof(${table.openingMinor}) = 'integer' and ${table.openingMinor} between 0 and 9007199254740991`
		)
	]
);

/** Signed changes to a stock, with optional retained bank evidence. */
export const financeCommitmentEntries = sqliteTable(
	'finance_commitment_entries',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		commitmentId: integer('commitment_id')
			.notNull()
			.references(() => financeCommitments.id, { onDelete: 'cascade' }),
		occurredOn: text('occurred_on').notNull(),
		amountMinor: integer('amount_minor').notNull(),
		transactionId: integer('transaction_id').references(() => financeTransactions.id, {
			onDelete: 'set null'
		}),
		note: text('note'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('finance_commitment_entries_user_stock_idx').on(
			table.userId,
			table.commitmentId,
			table.occurredOn
		),
		index('finance_commitment_entries_transaction_idx').on(table.userId, table.transactionId),
		uniqueIndex('finance_commitment_entries_stock_transaction_unique').on(
			table.userId,
			table.commitmentId,
			table.transactionId
		),
		check(
			'finance_commitment_entries_amount_check',
			sql`typeof(${table.amountMinor}) = 'integer' and ${table.amountMinor} between -9007199254740991 and 9007199254740991 and ${table.amountMinor} != 0`
		)
	]
);

/** Parts conserve their bank movement; custody never enters personal spending. */
export const financeTransactionAllocations = sqliteTable(
	'finance_transaction_allocations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		transactionId: integer('transaction_id')
			.notNull()
			.references(() => financeTransactions.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['personal', 'custody'] }).notNull(),
		amountMinor: integer('amount_minor').notNull(),
		category: text('category'),
		commitmentId: integer('commitment_id').references(() => financeCommitments.id, {
			onDelete: 'restrict'
		}),
		note: text('note'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('finance_allocations_user_transaction_idx').on(table.userId, table.transactionId),
		index('finance_allocations_commitment_idx').on(table.userId, table.commitmentId),
		check(
			'finance_allocations_kind_check',
			sql`(${table.kind} = 'personal' and ${table.commitmentId} is null) or (${table.kind} = 'custody' and ${table.commitmentId} is not null)`
		),
		check(
			'finance_allocations_amount_check',
			sql`typeof(${table.amountMinor}) = 'integer' and ${table.amountMinor} between -9007199254740991 and 9007199254740991 and ${table.amountMinor} != 0`
		)
	]
);

// --- Finance: statements ---

/**
 * A line from a bank export, kept as the bank said it.
 *
 * Signed minor units: negative left the account, positive arrived. The
 * fingerprint is what makes importing the same file twice a no-op — the
 * bank's own id when the export carries one, a hash of the line when (like a
 * card export) it does not. Tags and categories are not columns here on
 * purpose: they are rules applied at read time, so a rule written today
 * sorts last year's lines without a resweep.
 */
export const financeTransactions = sqliteTable(
	'finance_transactions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		/**
		 * Which ledger it moved through.
		 *
		 * No `ON DELETE` action, because SQLite's `ALTER TABLE … ADD COLUMN …
		 * REFERENCES` cannot carry one and the migration would disagree with
		 * this file for ever after. Deleting a ledger takes its lines with it
		 * in `services/ledgers.ts`, where the sentence about what is being
		 * destroyed also lives.
		 */
		ledgerId: integer('ledger_id').references(() => ledgers.id),
		/** The civil date the bank reports, YYYY-MM-DD. */
		occurredOn: text('occurred_on').notNull(),
		amountCents: integer('amount_cents').notNull(),
		description: text('description').notNull(),
		/** Which parser read it: 'nubank:conta_corrente', 'nubank:credit_card_month'. */
		source: text('source').notNull(),
		/** The bank's own id for the movement, when the export carries one. */
		externalId: text('external_id'),
		fingerprint: text('fingerprint').notNull(),
		/**
		 * What the movement was, when somebody said so.
		 *
		 * Null is not "unknown to be filled later": it means *derived from the
		 * sign* — negative is an expense, positive is income — and every
		 * figure that uses it says the meaning was assumed. A re-import, a
		 * rule change or a migration must never write this column, or history
		 * would be redefined by whatever ran last.
		 */
		kind: text('kind', {
			enum: ['expense', 'income', 'transfer', 'refund', 'fee', 'cash']
		}),
		/** Legs of one move between two owned accounts share this. */
		groupId: text('group_id'),
		/**
		 * The movement this one belongs to: the expense a refund reverses, or
		 * the payment a fee was charged on.
		 *
		 * No `REFERENCES` here on purpose. SQLite's `ALTER TABLE … ADD COLUMN`
		 * cannot carry an `ON DELETE` action, so a self-reference declared in
		 * this file would make the generated migration disagree with the
		 * schema for ever after (the parity test says so). Deleting a parent
		 * unlinks its children in `services/statements.ts`, where the sentence
		 * about what survives also lives.
		 */
		parentId: integer('parent_id'),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('finance_transactions_user_idx').on(table.userId),
		index('finance_transactions_user_date_idx').on(table.userId, table.occurredOn),
		index('finance_transactions_group_idx').on(table.groupId),
		index('finance_transactions_parent_idx').on(table.parentId),
		uniqueIndex('finance_transactions_fingerprint_unique').on(table.userId, table.fingerprint)
	]
);

/**
 * How statement lines are sorted, written as regular expressions.
 *
 * Categories are a partition: a line belongs to the first category whose
 * pattern matches, in position order, or to none — so a month's category
 * totals add up with nothing counted twice. Tags overlap freely: every tag
 * whose pattern matches applies, which is what makes a broad tag like
 * "healthy" possible and its monthly total honest about being a lens rather
 * than a sum.
 */
export const financeRules = sqliteTable(
	'finance_rules',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		kind: text('kind', { enum: ['category', 'tag'] }).notNull(),
		name: text('name').notNull(),
		/** A JavaScript regular expression source, matched case-insensitively. */
		pattern: text('pattern').notNull(),
		/**
		 * The colour a category paints its rows and its slice of the pie.
		 * Tags carry one too, for their chips. Assigned from a palette when
		 * the rule is made, and changeable.
		 */
		color: text('color').notNull().default('#475569'),
		/** Category precedence: lower goes first. Meaningless for tags. */
		position: integer('position').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('finance_rules_user_idx').on(table.userId),
		uniqueIndex('finance_rules_name_unique').on(table.userId, table.kind, table.name)
	]
);

// --- Gallery ---

/**
 * An album is a list of references, not a folder of files.
 *
 * The picture lives once in `media`; membership is a row here. Putting the
 * same picture in a second album is a second membership row — which is all
 * "duplicate" ever means in the gallery, so the bytes never double.
 */
export const albums = sqliteTable(
	'albums',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('albums_user_idx').on(table.userId),
		uniqueIndex('albums_user_name_unique').on(table.userId, table.name)
	]
);

export const albumMedia = sqliteTable(
	'album_media',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		albumId: integer('album_id')
			.notNull()
			.references(() => albums.id, { onDelete: 'cascade' }),
		mediaId: integer('media_id')
			.notNull()
			.references(() => media.id, { onDelete: 'cascade' }),
		position: integer('position').notNull().default(0),
		addedAt: text('added_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('album_media_user_idx').on(table.userId),
		index('album_media_media_idx').on(table.mediaId),
		uniqueIndex('album_media_album_media_unique').on(table.albumId, table.mediaId)
	]
);

/** Tags on pictures, the same shape diary entries and ideas use. */
export const mediaTags = sqliteTable(
	'media_tags',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		mediaId: integer('media_id')
			.notNull()
			.references(() => media.id, { onDelete: 'cascade' }),
		tagId: integer('tag_id')
			.notNull()
			.references(() => tags.id, { onDelete: 'cascade' })
	},
	(table) => [
		index('media_tags_user_idx').on(table.userId),
		index('media_tags_media_idx').on(table.mediaId),
		index('media_tags_tag_idx').on(table.tagId),
		uniqueIndex('media_tags_media_tag_unique').on(table.mediaId, table.tagId)
	]
);

// --- Health: Workouts ---
//
// A workout you do, planned like a meal: a named thing with a method, that you
// attach to a block on the week. It lives under Health beside habits and the
// numbers. Scheduling one is not a second kind of planning: a workout block is
// an ordinary block with a `workoutId` on it, exactly as a meal is a block with
// a `recipeId` — which is why "what does this week ask of me" stays a single
// join over the grid.

/**
 * The kinds of workout an account keeps.
 *
 * Its own table for the same reason an inventory section is: a fixed enum in
 * the schema is somebody else deciding what your training is made of, and the
 * fifth option being called "other" is the proof. Every account gets the five
 * that used to be hard-coded, and may rename, add to or remove them.
 */
export const workoutCategories = sqliteTable(
	'workout_categories',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('workout_categories_user_idx').on(table.userId),
		uniqueIndex('workout_categories_user_name_unique').on(table.userId, table.name)
	]
);

export const workouts = sqliteTable(
	'workouts',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		title: text('title').notNull(),
		/*
		 * What the session is, in the account's own words.
		 *
		 * It was a fixed list — strength, cardio, mobility, sport, other — which
		 * is a taxonomy nobody's body agrees with: somebody swims and lifts and
		 * does physio, and "other" is where three of those ended up. A row in a
		 * table the person owns, like an inventory section, seeded with the five
		 * that were hard-coded so nothing changes for anybody who was happy.
		 */
		categoryId: integer('category_id').references(() => workoutCategories.id, {
			onDelete: 'set null'
		}),
		/** The plan, rendered as Markdown like a recipe's method. */
		plan: text('plan').notNull().default(''),
		notes: text('notes').default(''),
		// A typical length, so a block scheduled from it can suggest a duration.
		minutes: integer('minutes'),
		lastDoneAt: text('last_done_at'),
		archivedAt: text('archived_at'),
		/** The subject this belongs to, if any — see `habits.notebookId`. */
		notebookId: integer('notebook_id').references(() => notebooks.id, { onDelete: 'set null' }),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('workouts_user_idx').on(table.userId),
		index('workouts_notebook_idx').on(table.notebookId),
		check('workouts_minutes_positive', sql`${table.minutes} IS NULL OR ${table.minutes} > 0`)
	]
);

/**
 * What a workout measures, declared on the workout itself.
 *
 * The session rows below are what actually happened; these are what this
 * workout is *for* — a run measures kilometres and a pace, a push day measures
 * what was benched and for how many reps. No amount: nothing is being recorded
 * here, only named, so that writing a session down is filling in numbers
 * beside words somebody already chose rather than typing "deadlifted" again
 * every week.
 *
 * A suggestion and not a rule. A session may measure anything, including
 * things this list never mentioned — the point is that the common case is
 * already on screen.
 */
export const workoutPlanMeasures = sqliteTable(
	'workout_plan_measures',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		workoutId: integer('workout_id')
			.notNull()
			.references(() => workouts.id, { onDelete: 'cascade' }),
		/** What is measured, in their words: "ran", "benched", "for". */
		activity: text('activity').notNull(),
		/** "km", "kg", "reps", "min" — theirs, and free to be empty. */
		unit: text('unit').notNull().default(''),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('workout_plan_measures_user_idx').on(table.userId),
		index('workout_plan_measures_workout_idx').on(table.workoutId)
	]
);

/**
 * One time a workout was done.
 *
 * `lastDoneAt` on the workout says when the most recent session was and
 * nothing else, which answers "am I keeping this up" and cannot answer "am I
 * getting stronger". A row per session is the register: the day it happened,
 * what was noted about it, and — in `workout_measures` below — how much of
 * what was actually done.
 *
 * Cascades from the workout, and `deleteWorkout` refuses once there are any:
 * deleting a plan is for one made by mistake, and a plan with history behind
 * it is archived instead.
 */
export const workoutSessions = sqliteTable(
	'workout_sessions',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		workoutId: integer('workout_id')
			.notNull()
			.references(() => workouts.id, { onDelete: 'cascade' }),
		/** The day it happened, as YYYY-MM-DD. Not a timestamp: nobody logs a set at 19:43. */
		doneOn: text('done_on').notNull(),
		notes: text('notes').notNull().default(''),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('workout_sessions_user_idx').on(table.userId),
		index('workout_sessions_workout_idx').on(table.workoutId),
		index('workout_sessions_done_idx').on(table.doneOn)
	]
);

/**
 * How much of what, in one session: ran 5 km, deadlifted 120 kg.
 *
 * Three columns rather than free text, because the point of writing it down
 * is being able to draw it later — "5km" in a notes field is a story about a
 * run, and `5` with `km` beside it is a point on a line. All three are the
 * person's own words and units; nothing here knows what a kilometre is, which
 * is what lets somebody log pages read or minutes held.
 *
 * `amount` is nullable: "did the mobility routine" is a thing that happened
 * with no number attached, and refusing to record it would send that back to
 * the notes field.
 */
export const workoutMeasures = sqliteTable(
	'workout_measures',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		sessionId: integer('session_id')
			.notNull()
			.references(() => workoutSessions.id, { onDelete: 'cascade' }),
		/** What was done, in their words: "ran", "deadlifted for 5 reps". */
		activity: text('activity').notNull(),
		amount: real('amount'),
		/** "km", "kg", "reps", "min" — theirs, and free to be empty. */
		unit: text('unit').notNull().default(''),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('workout_measures_user_idx').on(table.userId),
		index('workout_measures_session_idx').on(table.sessionId),
		// What a plot groups by, so the line for "ran" is one query.
		index('workout_measures_activity_idx').on(table.userId, table.activity)
	]
);

/**
 * A colour against an attribute, or against one value of it.
 *
 * The attributes themselves live in the item's own JSON — they are the thing's
 * shape, not a table — but a colour is not the thing's, it is the account's
 * decision about how to read a list of them. So it is here, keyed by the words
 * rather than by an id: an attribute has no id, it is a name somebody typed,
 * and renaming one carries its colour along by rewriting these rows with it.
 *
 * `value` is empty for a colour on the attribute itself, which everything of
 * that name wears unless its own value says otherwise. SQLite treats NULLs as
 * distinct, which would let two rows claim the same attribute, so the general
 * case is the empty string rather than null.
 */
export const inventoryAttributeColors = sqliteTable(
	'inventory_attribute_colors',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		key: text('key').notNull(),
		value: text('value').notNull().default(''),
		color: text('color').notNull()
	},
	(table) => [
		index('inventory_attribute_colors_user_idx').on(table.userId),
		uniqueIndex('inventory_attribute_colors_unique').on(table.userId, table.key, table.value)
	]
);

// --- Inventory: where things live ---
//
// The shopping list is a flat "to buy". An inventory is the other half — what
// you already have and *where it lives* — and the difference is classification:
// a tree of locations (house → room → chest → drawer) and free fields per item
// (a tape is 3m or 5m, a cable is USB-C or not), because not everything a home
// holds has the same attributes. So `locations` is that tree, and
// `inventory_items` grows a location it sits in and a bag of its own fields. The
// list stays the "I need it" view of the same rows; a row in a location with no
// need is "I have it".

export const locations = sqliteTable(
	'locations',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id),
		name: text('name').notNull(),
		// The tree. Null is a top-level location (a room, a building). A location
		// deleted takes its children's parent with it — they rise to where it
		// was, rather than vanishing with whatever was filed under them.
		parentId: integer('parent_id').references((): AnySQLiteColumn => locations.id, {
			onDelete: 'set null'
		}),
		notes: text('notes').default(''),
		sortOrder: integer('sort_order').notNull().default(0),
		createdAt: text('created_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`),
		updatedAt: text('updated_at')
			.notNull()
			.default(sql`(CURRENT_TIMESTAMP)`)
	},
	(table) => [
		index('locations_user_idx').on(table.userId),
		index('locations_parent_idx').on(table.parentId)
	]
);
