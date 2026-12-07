import { describe, expect, it } from 'vitest';
import { translator } from '$lib/i18n/core';
import { messages } from '$lib/i18n/catalogues/en';
import { leadLabel, leadMinutes, leadParts } from './reminder-lead';

const t = translator('en', messages);

describe('leadLabel', () => {
	it('says a lead in the units it is made of', () => {
		expect(leadLabel(t, 0)).toBe('Not at all');
		expect(leadLabel(t, 10)).toBe('10 min');
		expect(leadLabel(t, 120)).toBe('2 h');
		expect(leadLabel(t, 270)).toBe('4 h 30 min');
		expect(leadLabel(t, 1440)).toBe('A day');
		expect(leadLabel(t, 4320)).toBe('3 days');
		expect(leadLabel(t, 270 * 60)).toBe('11 d 6 h');
		expect(leadLabel(t, 1440 + 5)).toBe('1 d 5 min');
	});
});

describe('leadMinutes', () => {
	it('takes a fraction, and drops what falls between two minutes', () => {
		expect(leadMinutes(4.5, 'hours')).toBe(270);
		expect(leadMinutes(0.1, 'hours')).toBe(6);
		expect(leadMinutes(1.25, 'minutes')).toBe(1);
		expect(leadMinutes(1.999, 'minutes')).toBe(1);
		expect(leadMinutes(0.5, 'days')).toBe(720);
	});
});

describe('leadParts', () => {
	it('shows minutes in the largest unit they are a whole count of', () => {
		expect(leadParts(2880)).toEqual({ amount: 2, unit: 'days' });
		expect(leadParts(270)).toEqual({ amount: 270, unit: 'minutes' });
		expect(leadParts(180)).toEqual({ amount: 3, unit: 'hours' });
	});
});
