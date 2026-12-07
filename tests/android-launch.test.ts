import { describe, expect, test } from 'vitest';
import { runInNewContext } from 'node:vm';
import { launchScript } from '../scripts/android-launch.mjs';

function launch(values: Record<string, string>, path = '/') {
	const storage = new Map(Object.entries(values));
	const opened: string[] = [];
	const location = {
		origin: 'https://localhost',
		pathname: path,
		search: '',
		replace: (url: string) => opened.push(url)
	};
	const document = { documentElement: { style: { visibility: '' } } };
	runInNewContext(launchScript('1.2.3'), {
		location,
		navigator: { userAgent: 'Android OntoplanoApp' },
		localStorage: {
			getItem: (key: string) => storage.get(key) ?? null,
			setItem: (key: string, value: string) => storage.set(key, value),
			removeItem: (key: string) => storage.delete(key)
		},
		document,
		fetch: async () => ({
			ok: true,
			json: async () => ({ suggests: 'https://app.ontoplano.com' })
		}),
		setTimeout: () => 1,
		clearTimeout: () => {},
		URL,
		URLSearchParams
	});
	return { opened, document };
}

describe('Android early launch', () => {
	test('opens a connected instance before the app bundle runs', async () => {
		const { opened, document } = launch({
			'ontoplano:instance': 'https://app.ontoplano.com',
			'ontoplano:ringer-ready': 'https://app.ontoplano.com'
		});
		await new Promise(setImmediate);
		expect(opened).toEqual(['https://app.ontoplano.com/?app=android&app_version=1.2.3']);
		expect(document.documentElement.style.visibility).toBe('hidden');
	});

	test('leaves first launch and device handoffs to the normal client route', async () => {
		const chosen = { 'ontoplano:instance': 'https://app.ontoplano.com' };
		expect(launch(chosen).opened).toEqual([]);
		expect(
			launch({ ...chosen, 'ontoplano:ringer-ready': chosen['ontoplano:instance'] }, '/ring').opened
		).toEqual([]);
	});
});
