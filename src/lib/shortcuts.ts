// [AI - BEGIN]
// QOL quick win #8: keyboard shortcuts. The matcher is a pure function — no DOM, no
// Svelte state — so tests can cover it and the layout only wires it to a keydown event.
export interface ShortcutKey {
	key: string;
	ctrlKey: boolean;
	metaKey: boolean;
	altKey: boolean;
	/** True when the keystroke came from a text field: typing always beats shortcuts. */
	typing: boolean;
}

export interface ShortcutLink {
	href: string;
	label: string;
}

export type Shortcut =
	| { action: 'focus-search' }
	| { action: 'sync'; mode: 'incremental' }
	| { action: 'arm-g' }
	| { action: 'navigate'; href: string }
	| { action: 'none' };

/** How long `g` stays armed waiting for the section letter. */
export const G_WINDOW_MS = 1500;

function isTypingKey(k: ShortcutKey): boolean {
	return k.typing;
}

/**
 * Maps one keystroke to an action. `g` is a chord: the first press returns `arm-g`,
 * the caller arms it and passes `gArmed = true` for the next key, where a label prefix
 * (Dashboard → d, History → h, …) becomes a navigation.
 */
export function resolveShortcut(k: ShortcutKey, links: ShortcutLink[], gArmed: boolean): Shortcut {
	// Browser and editor chords belong to the browser, not to us.
	if (k.ctrlKey || k.metaKey || k.altKey || isTypingKey(k)) return { action: 'none' };

	if (gArmed) {
		const letter = k.key.toLowerCase();
		const link = links.find((l) => l.label.toLowerCase().startsWith(letter));
		return link ? { action: 'navigate', href: link.href } : { action: 'none' };
	}

	switch (k.key) {
		case 'g':
			return { action: 'arm-g' };
		case '/':
			return { action: 'focus-search' };
		case 's':
			return { action: 'sync', mode: 'incremental' };
		default:
			return { action: 'none' };
	}
}
// [AI - END]
