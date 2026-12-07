import { expect, test } from 'vitest';
import { joinNotes, labelOf, splitLabel } from '../src/lib/block-label';

/** A task's title and notes, and a block's one box, round-trip without loss. */
test('a task becomes a block’s writing and back', () => {
	const label = labelOf('ring the plumber', 'about the boiler\nbefore Friday');
	expect(label).toBe('ring the plumber\n\nabout the boiler\nbefore Friday');
	expect(splitLabel(label)).toEqual({
		title: 'ring the plumber',
		notes: 'about the boiler\nbefore Friday'
	});
});

test('no notes is the title alone, and a blank block is blank', () => {
	expect(labelOf('gym', '')).toBe('gym');
	expect(splitLabel('gym')).toEqual({ title: 'gym', notes: '' });
	expect(splitLabel('\n\n')).toEqual({ title: '', notes: '' });
	expect(splitLabel(null)).toEqual({ title: '', notes: '' });
});

test('notes from two places are both kept', () => {
	expect(joinNotes('from the block', '', 'from the day')).toBe('from the block\n\nfrom the day');
});
