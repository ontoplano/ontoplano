import { MAX_BLOCK_NOTES } from '$lib/planner-grid';

/**
 * A task's title and notes, and a block's one box of writing, as each other.
 *
 * A block has no title: its "notes" box is the label, and its first line is
 * what the grid draws. A task has both. Turning a task into a block put the
 * title in the label and the notes on the occurrence underneath, which no
 * block screen shows — so the notes looked lost the moment a task was made a
 * block. Now the notes go under the title in the one box, and come back out
 * when the block is a task again.
 */
export function labelOf(title: string, notes: string | null | undefined): string {
	const more = (notes ?? '').trim();
	return (more ? `${title.trim()}\n\n${more}` : title.trim()).slice(0, MAX_BLOCK_NOTES);
}

/** A block's writing as a title and the rest; either side of it may be empty. */
export function splitLabel(label: string | null | undefined): { title: string; notes: string } {
	const lines = (label ?? '').split('\n');
	const first = lines.findIndex((line) => line.trim() !== '');
	if (first === -1) return { title: '', notes: '' };
	return {
		title: lines[first].trim(),
		notes: lines
			.slice(first + 1)
			.join('\n')
			.trim()
	};
}

/** Two pieces of writing as one, a blank line between, neither lost. */
export function joinNotes(...parts: (string | null | undefined)[]): string {
	return parts
		.map((one) => (one ?? '').trim())
		.filter(Boolean)
		.join('\n\n');
}
