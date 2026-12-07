import type { Action } from 'svelte/action';
import { refAt, type PeekTask, type TodoRefs } from '$lib/markdown';

/**
 * A task reference, looked at without leaving the writing it is in.
 *
 * `TASK:#4` in a note is drawn as the task's title, and pressing it opens the
 * task. Resting on it shows the task itself — its state, its notes, its day —
 * as a card with nothing to press: reading the reference should not need a
 * trip to the list and back. One card for the whole app (`TaskPeek`, in the
 * layout); anything that draws references opts in with `use:peekRefs`.
 */

/** How long the pointer rests before the card appears — a little over a tooltip's. */
const DELAY_MS = 400;

export const peek = $state<{ task: PeekTask | null; rect: DOMRect | null; pinned: boolean }>({
	task: null,
	rect: null,
	pinned: false
});

/**
 * Put the card away. A pinned one stays through the pointer leaving it — that
 * is what pinning is — and goes only when asked by name (`force`): a press
 * outside it, Escape, or the page scrolling the reference away.
 */
export function hidePeek(force = false) {
	if (peek.pinned && !force) return;
	peek.task = null;
	peek.rect = null;
	peek.pinned = false;
}

const hide = () => hidePeek(true);

/**
 * On whatever holds rendered writing: the references inside it answer to a
 * resting pointer, and to focus, with the card of the task they name. The
 * map is the same one the references were resolved against.
 */
export const peekRefs: Action<HTMLElement, TodoRefs | undefined> = (node, initial) => {
	let refs = initial;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const refOf = (target: EventTarget | null) => {
		const ref = refAt(target);
		return ref?.kind === 'task' ? ref : null;
	};

	function show(ref: { seq: number; link: HTMLElement }) {
		const task = refs?.get(ref.seq)?.task;
		if (!task) return;
		// A pinned card is not replaced by resting on another reference.
		if (peek.pinned) return;
		peek.task = task;
		peek.rect = ref.link.getBoundingClientRect();
	}

	function enter(event: Event) {
		const ref = refOf(event.target);
		if (!ref) return;
		clearTimeout(timer);
		if (event.type === 'focusin') return show(ref);
		timer = setTimeout(() => show(ref), DELAY_MS);
	}

	function leave(event: Event) {
		if (!refOf(event.target)) return;
		clearTimeout(timer);
		hidePeek();
	}

	/*
	 * A press pins the card rather than going anywhere.
	 *
	 * Resting shows the task and leaving takes it away, which is right for a
	 * glance and wrong for reading: the card went the moment the pointer moved
	 * towards it. Pressed, it stays until a press outside it, and it carries
	 * the way into the task — so on a phone, which cannot rest, a tap is now
	 * how the card is seen at all. Captured, so the writing's own press
	 * handler never hears it and does not also open the task.
	 */
	function press(event: MouseEvent) {
		const ref = refOf(event.target);
		if (!ref || !refs?.get(ref.seq)?.task) return;
		// Writing that opens its references where they are — a notebook opens
		// the task in its own tab — keeps that; pinning is for where nothing does.
		if (node.closest('[data-opens-refs]')) return;
		event.preventDefault();
		event.stopPropagation();
		clearTimeout(timer);
		peek.pinned = false;
		show(ref);
		peek.pinned = true;
	}

	node.addEventListener('pointerover', enter);
	node.addEventListener('pointerout', leave);
	node.addEventListener('focusin', enter);
	node.addEventListener('focusout', leave);
	node.addEventListener('click', press, { capture: true });
	addEventListener('scroll', hide, { capture: true, passive: true });

	return {
		update(next) {
			refs = next;
		},
		destroy() {
			clearTimeout(timer);
			node.removeEventListener('pointerover', enter);
			node.removeEventListener('pointerout', leave);
			node.removeEventListener('focusin', enter);
			node.removeEventListener('focusout', leave);
			node.removeEventListener('click', press, { capture: true });
			removeEventListener('scroll', hide, { capture: true });
			hide();
		}
	};
};
