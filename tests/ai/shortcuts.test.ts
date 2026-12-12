// [AI - BEGIN]
// QOL quick win #8: keyboard shortcut matching — `/` search, `s` sync, `g`+letter jump.
import { describe, expect, it } from 'vitest';
import { G_WINDOW_MS, resolveShortcut, type ShortcutKey } from '../../src/lib/shortcuts';

const LINKS = [
	{ href: '/', label: 'Dashboard' },
	{ href: '/history', label: 'History' },
	{ href: '/exercises', label: 'Exercises' },
	{ href: '/routines', label: 'Routines' },
	{ href: '/coach', label: 'Coach' },
	{ href: '/settings', label: 'Settings' }
];

const key = (k: string, over: Partial<ShortcutKey> = {}): ShortcutKey => ({
	key: k,
	ctrlKey: false,
	metaKey: false,
	altKey: false,
	typing: false,
	...over
});

describe('plain keys', () => {
	it('focuses the page search on "/"', () => {
		expect(resolveShortcut(key('/'), LINKS, false)).toEqual({ action: 'focus-search' });
	});

	it('triggers an incremental sync on "s"', () => {
		expect(resolveShortcut(key('s'), LINKS, false)).toEqual({ action: 'sync', mode: 'incremental' });
	});

	it('arms the jump chord on "g" without navigating', () => {
		expect(resolveShortcut(key('g'), LINKS, false)).toEqual({ action: 'arm-g' });
	});

	it('ignores unrelated keys', () => {
		for (const k of ['a', 'Enter', 'Escape', '?', 'F5', '1', ' ']) {
			expect(resolveShortcut(key(k), LINKS, false)).toEqual({ action: 'none' });
		}
	});
});

describe('the g chord', () => {
	it('maps each section letter to its route', () => {
		expect(resolveShortcut(key('d'), LINKS, true)).toEqual({ action: 'navigate', href: '/' });
		expect(resolveShortcut(key('h'), LINKS, true)).toEqual({ action: 'navigate', href: '/history' });
		expect(resolveShortcut(key('e'), LINKS, true)).toEqual({ action: 'navigate', href: '/exercises' });
		expect(resolveShortcut(key('r'), LINKS, true)).toEqual({ action: 'navigate', href: '/routines' });
		expect(resolveShortcut(key('c'), LINKS, true)).toEqual({ action: 'navigate', href: '/coach' });
		// "s" is Settings here, not the sync shortcut — the chord is a different mode.
		expect(resolveShortcut(key('s'), LINKS, true)).toEqual({ action: 'navigate', href: '/settings' });
	});

	it('is case-insensitive and refuses an unknown letter', () => {
		expect(resolveShortcut(key('H'), LINKS, true)).toEqual({ action: 'navigate', href: '/history' });
		expect(resolveShortcut(key('z'), LINKS, true)).toEqual({ action: 'none' });
		// an armed chord must not chain into another chord
		expect(resolveShortcut(key('g'), LINKS, true)).toEqual({ action: 'none' });
	});
});

describe('suppressed contexts', () => {
	it('does nothing while the user is typing', () => {
		expect(resolveShortcut(key('/', { typing: true }), LINKS, false)).toEqual({ action: 'none' });
		expect(resolveShortcut(key('s', { typing: true }), LINKS, false)).toEqual({ action: 'none' });
		expect(resolveShortcut(key('d', { typing: true }), LINKS, true)).toEqual({ action: 'none' });
	});

	it('leaves browser and editor chords alone', () => {
		expect(resolveShortcut(key('s', { metaKey: true }), LINKS, false)).toEqual({ action: 'none' });
		expect(resolveShortcut(key('s', { ctrlKey: true }), LINKS, false)).toEqual({ action: 'none' });
		expect(resolveShortcut(key('/', { altKey: true }), LINKS, false)).toEqual({ action: 'none' });
	});

	it('exposes the chord window so the layout can disarm it', () => {
		expect(G_WINDOW_MS).toBeGreaterThan(500);
		expect(G_WINDOW_MS).toBeLessThanOrEqual(3000);
	});
});
// [AI - END]
