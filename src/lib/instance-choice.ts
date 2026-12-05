import {
	APP_LAUNCH_PARAM,
	APP_LAUNCH_VALUE,
	APP_USER_AGENT,
	APP_VERSION_PARAM
} from '$lib/platform';

/**
 * Which instance this app opens on, when the person has said.
 *
 * A build opens on its own instance — that is what the flavours are for — and
 * this is the override: chosen on `/instance`, kept in the browser it was
 * chosen in, and read at launch. Nothing about it is an account setting,
 * because it decides *which* account system is being talked to.
 */
export const OFFICIAL_INSTANCE = 'https://app.ontoplano.com';

/**
 * What the phone app adds to the user agent.
 *
 * The one thing a page can still see about its shell once it has been sent to
 * somebody else's origin, where the app's own globals do not reach. It is how
 * the instance screen knows to offer the way back to the copy on the phone —
 * an offer that would be a dead end in a desktop browser.
 *
 * `scripts/android-flavours.mjs` reads this string out of this file and puts
 * it in every flavour's Capacitor config, so the two cannot disagree.
 */
/*
 * One definition, in `$lib/platform` with the rest of what the app announces
 * about itself — the server has to read the same token, and two spellings of
 * it is one rename away from a phone the server stops recognising. Re-exported
 * so everything already asking this module still finds it.
 */
export { APP_USER_AGENT } from '$lib/platform';

/**
 * Where the copy of the app on the phone is served from.
 *
 * Capacitor's own origin on Android, which is fixed unless the shell's config
 * changes it — and the shell does not. Leaving an instance means navigating
 * here, because the phone-only instance is not a place the app can go "back"
 * to: it is a different origin with its own storage, and only an address
 * reaches it.
 */
export const DEVICE_ORIGIN = 'https://localhost';

/** Where an instance hands the phone the key it rings with. */
export const RING_PATH = '/ring';

/** Where the question is asked. Also where leaving an instance lands. */
export const CHOOSE_PATH = '/instance';

/**
 * What a launch says when the phone has no key for the instance it is opening.
 *
 * Read on the instance's side, where there is a session to mint one with.
 */
export const RING_PARAM = 'ring';

/**
 * What a launch says when a turn is already going round.
 *
 * Choosing an instance starts the mark turning, and the instance is a new
 * document: the page that started it is gone before the load it is about has
 * finished, so it cannot be the page that lands it. This is how the turn
 * crosses — the arriving app sees the word on its address, picks the turn up
 * on its own mark at first paint, and lands it when it is actually ready.
 * Nothing else can carry it: the two are different origins, so there is no
 * storage and no message between them, only the address.
 */
export const SPINNING_PARAM = 'spinning';

/**
 * What a trip through `/ring` did, said on the way back.
 *
 * Setting this phone up to ring is a round trip to the device's own origin and
 * straight back — the key is minted where the session is and stored where the
 * shell is, and those are two origins. From the outside it is a flicker and
 * then the page you were already on, which is indistinguishable from a button
 * that does nothing. So the trip says what it did, and the app that lands says
 * it out loud.
 */
export const RANG_PARAM = 'rang';

/**
 * What a launch from a home-screen widget carries: the page it was pressed for.
 *
 * The shell does not know which instance the app opens — that is kept in this
 * origin's storage — so a widget's tap arrives here, on the copy of the app
 * the phone carries, and is sent on from here like any other launch.
 */
export const OPENING_PARAM = 'open';

/**
 * The address to open on `instance` for what a launch asked, or null.
 *
 * A path is taken as a page of that instance; a whole address only when it is
 * that instance's own. Anything else is refused rather than followed: the
 * activity a widget launches can be started by any app on the phone, and it
 * must not be a way to put somebody else's page inside this one.
 */
export function openingOn(instance: string, asked: string | null): string | null {
	if (!asked) return null;
	try {
		const home = new URL(instance);
		const there = new URL(asked, home);
		return there.origin === home.origin ? there.href : null;
	} catch {
		return null;
	}
}

/** The mark saying the answer is this phone. */
export const ARRIVING_HOME = 'here';

/** The mark carrying an instance to adopt and open. */
export const ARRIVING_AT = 'at';

/**
 * The mark saying "ask me again" — the way out of an instance.
 *
 * Without it, going back to the question would be answered by the question
 * itself: the launch reads what was chosen last time and sends you straight
 * back to the instance you were trying to leave. This forgets first.
 */
export const ARRIVING_TO_ASK = 'ask';

/**
 * The address of the question, for a page that wants out of wherever it is.
 *
 * Always the copy of the app on the device, never `/instance` on the instance
 * being left: that instance may be running a version of ontoplano old enough
 * not to have this screen, and a way back that depends on what somebody else
 * deployed is not a way back.
 */
export const askAgainOnThisPhone = (): string =>
	`${DEVICE_ORIGIN}${CHOOSE_PATH}?${ARRIVING_TO_ASK}=1`;

/**
 * The question's address on the copy of the app the phone carries, carrying
 * the answer with it.
 *
 * Where a page served by an instance sends the choice. The app decides at
 * launch where to go and reads that decision out of the device origin's
 * storage, which a page on somebody else's origin cannot write — storage
 * belongs to the origin. So the answer travels as an address instead: nothing
 * for this phone, or the instance to open from now on.
 */
export const chooseOnThisPhone = (instance: string | null, spinning = false): string => {
	const answer = instance ? `${ARRIVING_AT}=${encodeURIComponent(instance)}` : `${ARRIVING_HOME}=1`;
	// The turn carries across this hop too — the device's own copy is the next
	// document, and it hands the word on again when it forwards.
	const also = spinning ? `&${SPINNING_PARAM}=1` : '';
	return `${DEVICE_ORIGIN}${CHOOSE_PATH}?${answer}${also}`;
};

/**
 * The file each flavour ships saying which address its first screen suggests.
 *
 * Served from the app's own origin, so it is only ever there in the app — a
 * hosted instance has no such file and the fetch that looks for it fails
 * quietly, which is the right answer for a browser.
 */
export const INSTANCE_SUGGESTION_FILE = 'instance-suggestion.json';

/** Whether this page is being drawn inside the phone app, wherever it came from. */
export function inPhoneApp(): boolean {
	if (typeof navigator === 'undefined') return false;
	return navigator.userAgent.includes(APP_USER_AGENT);
}

/**
 * The address this build suggests, or null.
 *
 * Only a suggestion: it fills the address field on the instance screen and is
 * never navigated to on its own. A build that ships no such file — every web
 * build — gets null, and the screen falls back to the official instance.
 */
export async function suggestedInstance(): Promise<string | null> {
	try {
		const answer = await fetch(`/${INSTANCE_SUGGESTION_FILE}`, { cache: 'no-store' });
		if (!answer.ok) return null;
		const said = (await answer.json()) as { suggests?: unknown };
		return typeof said.suggests === 'string' && said.suggests ? said.suggests : null;
	} catch {
		return null;
	}
}

/**
 * The address a launch actually navigates to: the instance, wearing the mark.
 *
 * `?app=android` is how the instance's pages learn they are inside the app —
 * see `$lib/platform.ts` — and the shell's own version rides beside it, so an
 * instance that has moved on can say "update the app". Announced here, on the
 * way out of the copy on the device, because this is the one line every
 * launch passes through; the server keeps both in cookies and takes the
 * parameters straight back off the address.
 */
export function launchAddress(
	instance: string,
	opts: { ring?: boolean; spinning?: boolean; rang?: 'on' | 'off' | 'failed' } = {}
): string {
	try {
		const url = new URL(instance);
		url.searchParams.set(APP_LAUNCH_PARAM, APP_LAUNCH_VALUE);
		if (typeof __APP_VERSION__ === 'string')
			url.searchParams.set(APP_VERSION_PARAM, __APP_VERSION__);
		/*
		 * …and, when this phone is not yet ringing for it, a word saying so.
		 *
		 * An instance cannot wake a phone and a phone cannot be told to ring by
		 * a page on the instance's origin — the two halves are on two origins,
		 * and only the copy of the app the phone carries can talk to the shell.
		 * So the phone says what it needs on the way out, and the instance
		 * answers by minting the key and sending it back here. Nobody presses
		 * anything: being signed in to an instance in the app is the whole of
		 * what somebody should have to do to be reminded by it.
		 */
		if (opts.ring) url.searchParams.set(RING_PARAM, '1');
		// …and that a turn is already going round, for the app to finish.
		if (opts.spinning) url.searchParams.set(SPINNING_PARAM, '1');
		// …and what the trip through `/ring` just did, for the app to say.
		if (opts.rang) url.searchParams.set(RANG_PARAM, opts.rang);
		return url.toString();
	} catch {
		// Whatever this address is, it is not one to decorate — let the
		// navigation fail or succeed as itself.
		return instance;
	}
}

const KEPT_AT = 'ontoplano:instance';
/** The native alarm clock was confirmed for this instance on this phone. */
const RINGER_READY_AT = 'ontoplano:ringer-ready';

export function rememberRingerReady(instance: string | null): void {
	try {
		if (instance) localStorage.setItem(RINGER_READY_AT, instance);
		else localStorage.removeItem(RINGER_READY_AT);
	} catch {
		/* a browser without storage still takes the ordinary launch path */
	}
}

/**
 * What is written down when the answer is "this phone".
 *
 * A value rather than an absent key, because the two are different answers:
 * nothing written down means nobody has been asked yet, and the app asks. If
 * choosing the phone erased the key instead, the question would come back
 * every launch.
 */
const PHONE = 'phone';

/** What was chosen here: an address, `'phone'`, or null for nobody has said. */
export function storedChoice(): string | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		return localStorage.getItem(KEPT_AT);
	} catch {
		return null;
	}
}

/** The address chosen here, or null for this phone — or for not yet asked. */
export function storedInstance(): string | null {
	const choice = storedChoice();
	return choice && choice !== PHONE ? choice : null;
}

/** Whether the answer here was "this phone". */
export function choseThisPhone(): boolean {
	return storedChoice() === PHONE;
}

/** Remember it — null means "this device is the instance". */
export function rememberInstance(url: string | null): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(KEPT_AT, url || PHONE);
		if (url !== localStorage.getItem(RINGER_READY_AT)) rememberRingerReady(null);
		if (!url) rememberPhoneInstance();
	} catch {
		/* a browser that refuses storage still gets the app it is looking at */
	}
}

/**
 * That a phone-only instance was once started here.
 *
 * Kept apart from the choice itself, and never cleared: connecting to a server
 * afterwards does not delete what is on the phone, so the question on the
 * instance screen stops being "start one" and becomes "go back to the one you
 * have". Somebody who has written a month into this device and then tried the
 * official instance should not be offered a button that reads like it is about
 * to start again from nothing.
 */
const PHONE_MADE_AT = 'ontoplano:phone-instance';

/** Whether this device has been an instance at some point. */
export function phoneInstanceExists(): boolean {
	if (typeof localStorage === 'undefined') return false;
	try {
		return localStorage.getItem(PHONE_MADE_AT) === 'yes';
	} catch {
		return false;
	}
}

/** Remember that it does. Called the first time the phone is chosen. */
export function rememberPhoneInstance(): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(PHONE_MADE_AT, 'yes');
	} catch {
		/* a browser that refuses storage still gets the instance it is looking at */
	}
}

/**
 * The build's suggestion, as it stood when the chosen address matched it.
 *
 * The DEV app suggests the laptop's address on the wifi, and that address
 * moves. A choice is kept across updates — it is localStorage — so a phone
 * that took the suggestion once kept opening the old address after a build
 * that suggested the new one. Writing down that the choice *was* the
 * suggestion is what lets a later build move it on; an address somebody
 * typed was never a suggestion and is never touched.
 */
const SUGGESTED_AT = 'ontoplano:instance-suggested';

function keptSuggestion(): string | null {
	if (typeof localStorage === 'undefined') return null;
	try {
		return localStorage.getItem(SUGGESTED_AT);
	} catch {
		return null;
	}
}

function keepSuggestion(url: string): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(SUGGESTED_AT, url);
	} catch {
		/* nothing to keep in a browser that refuses storage */
	}
}

/**
 * Where a kept choice should go now: the build's new suggestion when the
 * choice was its old one, the choice itself otherwise.
 */
export function followSuggestion(
	kept: string,
	suggestedThen: string | null,
	suggestedNow: string | null
): string {
	if (!suggestedNow || !suggestedThen) return kept;
	return kept === suggestedThen ? suggestedNow : kept;
}

/**
 * The kept address, moved on if it was a suggestion this build has replaced —
 * and written down as the suggestion whenever the two agree, so the next build
 * can tell.
 */
export async function keptInstanceNow(kept: string): Promise<string> {
	const now = await suggestedInstance();
	const next = followSuggestion(kept, keptSuggestion(), now);
	if (next !== kept) rememberInstance(next);
	if (now && next === now) keepSuggestion(now);
	return next;
}

/** Forget it, so the next launch asks again. Leaving an instance does this. */
export function forgetInstance(): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.removeItem(KEPT_AT);
	} catch {
		/* nothing to forget in a browser that refuses storage */
	}
}
