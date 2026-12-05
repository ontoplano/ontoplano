/**
 * Put the connected Android app on its chosen instance before SvelteKit boots.
 * The fallback still belongs to the ordinary client hook: first launch, this
 * phone, a reminder handoff, and a phone whose ringer has not been checked yet.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = JSON.parse(
	readFileSync(new URL('../package.json', import.meta.url), 'utf8')
).version;
const OUTPUT = new URL('../build-isolated/', import.meta.url);
const SCRIPT_NAME = 'android-launch.js';

export function launchScript(version = VERSION) {
	return `(() => {
	if (location.origin !== 'https://localhost' || !navigator.userAgent.includes('OntoplanoApp')) return;
	if (location.pathname !== '/' || new URLSearchParams(location.search).has('spinning')) return;
	let chosen;
	try {
		chosen = localStorage.getItem('ontoplano:instance');
		if (!chosen || localStorage.getItem('ontoplano:ringer-ready') !== chosen) return;
	} catch { return; }
	let destination;
	try {
		destination = new URL(chosen);
		if (!['http:', 'https:'].includes(destination.protocol)) return;
	} catch { return; }
	document.documentElement.style.visibility = 'hidden';
	const reveal = setTimeout(() => { document.documentElement.style.visibility = ''; }, 8000);
	(async () => {
		try {
			const response = await fetch('/instance-suggestion.json', { cache: 'no-store' });
			if (response.ok) {
				const answer = await response.json();
				const suggested = typeof answer.suggests === 'string' ? answer.suggests : null;
				const previous = localStorage.getItem('ontoplano:instance-suggested');
				if (suggested && previous === chosen && suggested !== chosen) {
					localStorage.setItem('ontoplano:instance', suggested);
					localStorage.removeItem('ontoplano:ringer-ready');
					location.reload(); // The ordinary hook checks the new instance's ringer.
					return;
				}
				if (suggested && suggested === chosen)
					localStorage.setItem('ontoplano:instance-suggested', suggested);
			}
		} catch { /* A missing suggestion never prevents opening the saved instance. */ }
		const asked = new URLSearchParams(location.search).get('open');
		if (asked) {
			try {
				const page = new URL(asked, destination);
				if (page.origin === destination.origin) destination = page;
			} catch { /* Ignore a malformed widget target. */ }
		}
		destination.searchParams.set('app', 'android');
		destination.searchParams.set('app_version', ${JSON.stringify(version)});
		location.replace(destination.href);
	})().catch(() => {
		clearTimeout(reveal);
		document.documentElement.style.visibility = '';
	});
})();\n`;
}

export function prepareAndroidLaunch() {
	const index = new URL('index.html', OUTPUT);
	const html = readFileSync(index, 'utf8');
	const tag = `<script src="/${SCRIPT_NAME}"></script>`;
	const withoutLauncher = html.replace(tag, '');
	const policy = /<meta http-equiv="content-security-policy"[^>]*>/;
	if (!policy.test(withoutLauncher))
		throw new Error('The Android page has no content security policy');
	writeFileSync(
		index,
		withoutLauncher.replace(policy, (meta) => `${meta}\n\t\t${tag}`)
	);
	writeFileSync(new URL(SCRIPT_NAME, OUTPUT), launchScript());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
	prepareAndroidLaunch();
