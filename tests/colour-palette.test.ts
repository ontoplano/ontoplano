/**
 * The colours somebody picked, so they can go back to one.
 *
 * The rules that matter: the recent row is short and has no repeats, a named
 * colour is never spent on a recent place and never falls off, and the shelf
 * belongs to the account that filled it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeDatabase, OWNER, STRANGER, seedAccounts } from './helpers/db';
import {
	EMPTY_PALETTE,
	RECENT_COLOURS,
	forgetColour,
	nameColour,
	parsePalette,
	remember
} from '../src/lib/colour-palette';

describe('the palette, as arithmetic', () => {
	test('the last few picked, newest first, no repeats, case folded', () => {
		let p = EMPTY_PALETTE;
		for (const c of ['#111111', '#222222', '#333333', '#444444', '#555555', '#222222'])
			p = remember(p, c);
		expect(p.recent).toEqual(['#222222', '#555555', '#444444', '#333333']);
		expect(p.recent).toHaveLength(RECENT_COLOURS);
		expect(remember(p, '#AAAAAA').recent[0]).toBe('#aaaaaa');
	});

	test('a named colour leaves the recent row and is not spent on it again', () => {
		let p = remember(EMPTY_PALETTE, '#336699');
		p = nameColour(p, '#336699', 'Sea');
		expect(p).toEqual({ recent: [], named: [{ name: 'Sea', color: '#336699' }] });
		expect(remember(p, '#336699')).toEqual(p);
	});

	test('one swatch per colour and one colour per name', () => {
		let p = nameColour(EMPTY_PALETTE, '#336699', 'Sea');
		p = nameColour(p, '#336699', 'Ocean');
		expect(p.named).toEqual([{ name: 'Ocean', color: '#336699' }]);
		p = nameColour(p, '#003366', 'Ocean');
		expect(p.named).toEqual([{ name: 'Ocean', color: '#003366' }]);
	});

	test('forgetting takes it off either shelf', () => {
		let p = nameColour(remember(EMPTY_PALETTE, '#111111'), '#222222', 'Two');
		p = forgetColour(forgetColour(p, '#111111'), '#222222');
		expect(p).toEqual(EMPTY_PALETTE);
	});

	test('whatever was stored that is not a palette is dropped, not trusted', () => {
		expect(parsePalette('nonsense')).toEqual(EMPTY_PALETTE);
		expect(
			parsePalette({
				recent: ['#123456', 'red', 'url(x)'],
				named: [{ name: 'ok', color: '#abcdef' }, { name: '', color: '#000000' }, { color: '#fff' }]
			})
		).toEqual({ recent: ['#123456'], named: [{ name: 'ok', color: '#abcdef' }] });
	});
});

describe('the palette, stored', () => {
	const database = makeDatabase();
	seedAccounts(database.path);
	afterAll(() => database.remove());

	let service: typeof import('../src/lib/services/colour-palette');
	beforeAll(async () => {
		service = await import('../src/lib/services/colour-palette');
	});

	test('picked and named colours come back, to the account that picked them', () => {
		service.rememberColour(OWNER, '#884422');
		service.keepColour(OWNER, '#336699', 'Sea');
		expect(service.getPalette(OWNER)).toEqual({
			recent: ['#884422'],
			named: [{ name: 'Sea', color: '#336699' }]
		});
		expect(service.getPalette(STRANGER)).toEqual(EMPTY_PALETTE);
	});

	test('anything that is not a colour, or a kept colour without a name, is refused', () => {
		expect(() => service.rememberColour(OWNER, 'javascript:alert(1)')).toThrow();
		expect(() => service.keepColour(OWNER, '#123456', '   ')).toThrow();
	});

	test('a dropped colour is gone', () => {
		service.dropColour(OWNER, '#336699');
		expect(service.getPalette(OWNER).named).toEqual([]);
	});
});
