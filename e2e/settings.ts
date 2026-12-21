import type { PlaywrightTestConfig } from '@playwright/test';

export const DEVICE_TEST_TIMEOUT = 60_000;

/*
 * One more go, on CI only, for every project.
 *
 * The runner's Chromium segfaults now and then while a context is being
 * closed, and whichever test asks that worker for the next context fails
 * with `browser.newContext: Target page, context or browser has been closed`
 * without having run. This was the device build's alone; the app shards hit
 * it too, and since a release PR is rerun until green and the merge push is
 * not, it left master red after nearly every release. A retry gets a new
 * worker and a new browser; a test that fails for itself fails twice, and one
 * that only passes the second time is still reported as flaky.
 */
export const CI_RETRIES = process.env.CI ? 1 : 0;

// The bundled headless shell crashes while opening new contexts on both local
// Linux and CI. Use Playwright's full Chromium in headless mode instead.
export const chromiumBrowser = { channel: 'chromium' as const };

/** A missing control fails promptly, even inside a longer workflow. */
export const browserChecks = {
	forbidOnly: !!process.env.CI,
	retries: CI_RETRIES,
	// A broken shared fixture should not burn the whole shard's time budget.
	maxFailures: process.env.CI ? 3 : 0,
	timeout: 30_000,
	expect: { timeout: 5_000 },
	reporter: [
		['list'],
		['html', { open: 'never' }],
		['json', { outputFile: 'test-results/timings.json' }]
	],
	use: {
		actionTimeout: 10_000,
		navigationTimeout: 20_000,
		timezoneId: 'UTC',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	}
} satisfies PlaywrightTestConfig;
