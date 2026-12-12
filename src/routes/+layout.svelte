<!-- [AI ASSISTED CODE] App shell: nav + live sync control. -->
<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	// [AI - BEGIN] QOL #8: the shortcut matcher lives in a plain module so tests can cover it.
	import { G_WINDOW_MS, resolveShortcut, type ShortcutLink } from '#lib/shortcuts.js';
	// [AI - END]

	let { data, children } = $props();

	// The sign-in screen stands alone: nav links there just bounce back to the gate.
	const bare = $derived(page.url.pathname.replace(/\/+$/, '') === '/login');

	const links: Array<ShortcutLink & { key: string }> = [
		{ href: '/', label: 'Dashboard', key: 'd' },
		{ href: '/history', label: 'History', key: 'h' },
		{ href: '/exercises', label: 'Exercises', key: 'e' },
		{ href: '/routines', label: 'Routines', key: 'r' },
		{ href: '/coach', label: 'Coach', key: 'c' },
		{ href: '/settings', label: 'Settings', key: 's' }
	];

	// [AI - BEGIN]
	type SyncReportSummary = {
		mode: string;
		workoutsWritten: number;
		workoutsDeleted: number;
		routinesWritten: number;
		routinesPruned: number;
		finishedAt: string;
	};
	type Sync = {
		running: boolean;
		stage: string;
		detail: string;
		lastReport: SyncReportSummary | null;
		lastError: string | null;
	};
	// The header seeds from the server payload; polling replaces it from then on.
	// svelte-ignore state_referenced_locally
	let sync = $state<Sync | null>(data.sync);
	let syncing = $derived(sync?.running ?? false);
	let pollTimer: ReturnType<typeof setInterval> | null = null;

	function ago(iso: string): string {
		const s = Math.floor((Date.now() - Date.parse(iso)) / 1000);
		if (s < 60) return 'just now';
		const m = Math.floor(s / 60);
		if (m < 60) return `${m} min ago`;
		const h = Math.floor(m / 60);
		if (h < 48) return `${h} h ago`;
		return `${Math.floor(h / 24)} d ago`;
	}

	/** One-line sync result shown next to the Update button while idle. */
	const idleSyncLabel = $derived.by(() => {
		if (syncing || !sync) return '';
		const r = sync.lastReport;
		if (!r) return 'never synced';
		const parts = [`synced ${ago(r.finishedAt)}`, `+${r.workoutsWritten} workouts`];
		if (r.workoutsDeleted) parts.push(`−${r.workoutsDeleted}`);
		if (r.routinesPruned) parts.push(`−${r.routinesPruned} routines`);
		return parts.join(' · ');
	});
	// [AI - END]

	async function triggerSync(mode: 'full' | 'incremental') {
		sync = { ...(sync ?? { stage: '', detail: '', lastReport: null, lastError: null }), running: true, stage: 'Starting', detail: mode };
		try {
			const res = await fetch('/api/sync', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ mode })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				sync = { ...(sync as Sync), running: false, lastError: body.error ?? `sync failed (${res.status})` };
			}
		} catch (err) {
			sync = {
				...(sync as Sync),
				running: false,
				lastError: err instanceof Error ? err.message : String(err)
			};
		}
		startPolling();
	}

	// [AI - BEGIN]
	function stopPolling() {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = null;
		}
	}

	function startPolling() {
		if (pollTimer) return;
		pollTimer = setInterval(async () => {
			try {
				const res = await fetch('/api/sync');
				if (!res.ok) return;
				sync = await res.json();
				// The sync finished: stop without waiting for the effect below.
				if (!sync?.running) stopPolling();
			} catch {
				/* transient network error — keep polling */
			}
		}, 1200);
	}

	// `syncing` is a derived boolean, so this effect re-runs only when the flag flips,
	// not on every 1.2 s poll update — otherwise the teardown would kill the interval
	// and `pollTimer` (a plain let) would block the restart.
	$effect(() => {
		if (syncing) startPolling();
		return stopPolling;
	});
	// [AI - END]

	// [AI - BEGIN]
	// QOL #7 — theme. The setting is stored server-side (SQLite) so it follows the account,
	// while localStorage lets app.html paint the right palette before the first frame.
	// The server value wins: this effect rewrites localStorage, so a theme picked on
	// another device takes over on the next load.
	// svelte-ignore state_referenced_locally
	let theme = $state<'dark' | 'light'>(data.settings?.theme ?? 'dark');

	$effect(() => {
		document.documentElement.setAttribute('data-theme', theme);
		try {
			localStorage.setItem('hevy-theme', theme);
		} catch {
			/* storage blocked (private mode) — the setting still persists server-side */
		}
		// Keep the installed-PWA/browser chrome in step with the palette.
		document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f6f9' : '#0a0b0d');
	});

	async function toggleTheme() {
		const next = theme === 'light' ? 'dark' : 'light';
		theme = next;
		try {
			const res = await fetch('/api/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ theme: next })
			});
			if (!res.ok) theme = next === 'light' ? 'dark' : 'light';
		} catch {
			theme = next === 'light' ? 'dark' : 'light';
		}
	}

	// QOL #8 — shortcuts. `/` focuses the page's search box, `s` runs an incremental
	// sync, `g` + a section letter jumps to that section.
	let gArmed = false;
	let gTimer: ReturnType<typeof setTimeout> | null = null;

	function disarmG() {
		if (gTimer) clearTimeout(gTimer);
		gTimer = null;
		gArmed = false;
	}

	function onKeydown(event: KeyboardEvent) {
		const target = event.target as HTMLElement | null;
		const typing =
			!!target &&
			(target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

		const armed = gArmed;
		disarmG();
		const shortcut = resolveShortcut(
			{ key: event.key, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, typing },
			links,
			armed
		);
		if (shortcut.action === 'none') return;
		event.preventDefault();

		switch (shortcut.action) {
			case 'arm-g':
				gArmed = true;
				gTimer = setTimeout(disarmG, G_WINDOW_MS);
				break;
			case 'focus-search':
				document.querySelector<HTMLInputElement>('[data-search-input]')?.focus();
				break;
			case 'sync':
				if (!syncing) void triggerSync('incremental');
				break;
			case 'navigate':
				void goto(shortcut.href);
				break;
		}
	}

	// The login screen has nothing to jump to and no search box, so the listener is
	// only attached for the framed app.
	$effect(() => {
		if (bare) return;
		window.addEventListener('keydown', onKeydown);
		return () => {
			window.removeEventListener('keydown', onKeydown);
			disarmG();
		};
	});
	// [AI - END]
</script>

{#if bare}
	{@render children()}
{:else}
	<div class="min-h-screen">
		<header class="sticky top-0 z-20 border-b border-line bg-ink/85 backdrop-blur">
			<div class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
				<a href="/" class="flex items-center gap-2">
					<span class="grid h-7 w-7 place-items-center rounded-md bg-accent text-ink text-[13px] font-black">H</span>
					<span class="text-[15px] font-semibold tracking-tight">Hevy Coach</span>
				</a>

				<nav class="flex flex-1 flex-wrap items-center gap-1">
					{#each links as link}
						<a
							href={link.href}
							title={`Jump with g+${link.key}`}
							class="rounded-md px-2.5 py-1.5 text-[13px] transition-colors {page.url.pathname === link.href
								? 'bg-ink-3 text-accent'
								: 'text-fg-dim hover:bg-ink-2 hover:text-fg'}"
						>
							{link.label}
						</a>
					{/each}
				</nav>

				<div class="flex items-center gap-2">
					<!-- [AI - BEGIN] QOL #7: palette switch, persisted through PUT /api/settings. -->
					<button
						onclick={() => void toggleTheme()}
						aria-label={theme === 'light' ? 'Switch to the dark theme' : 'Switch to the light theme'}
						title={theme === 'light' ? 'Dark theme' : 'Light theme'}
						class="grid h-8 w-8 place-items-center rounded-md border border-line text-[13px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
					>
						{theme === 'light' ? '☾' : '☀'}
					</button>
					<!-- [AI - END] -->
					{#if syncing}
						<span class="flex items-center gap-2 rounded-md border border-line bg-ink-2 px-2.5 py-1.5 text-[12px] text-fg-dim">
							<span class="h-1.5 w-1.5 animate-pulse rounded-full bg-accent"></span>
							{sync?.stage ?? 'Syncing'}{sync?.detail ? ` · ${sync.detail}` : ''}
						</span>
					{:else}
						<!-- [AI - BEGIN] Idle state also shows when/how much the last sync brought in. -->
						{#if idleSyncLabel}
							<span class="hidden text-[11px] tabular text-fg-faint sm:inline" title="Last sync result">
								{idleSyncLabel}
							</span>
						{/if}
						<!-- [AI - END] -->
						<button
							onclick={() => triggerSync('incremental')}
							class="rounded-md border border-line px-2.5 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
							title="Fetch only workouts changed since the last sync"
						>
							Update
						</button>
						<button
							onclick={() => triggerSync('full')}
							class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim"
							title="Re-pull workouts, exercise library, routines and measurements"
						>
							Full sync
						</button>
					{/if}

					{#if data.authEnabled}
						<a
							href="/logout"
							class="rounded-md border border-line px-2.5 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
							title="Forget this browser's session"
						>
							Sign out
						</a>
					{/if}
				</div>
			</div>

			{#if data.loadError}
				<div class="border-t border-bad/30 bg-bad/10 px-4 py-2 text-[12px] text-bad">
					Startup error: {data.loadError}
				</div>
			{:else if !data.settings?.hevyKeyPresent}
				<div class="border-t border-warn/30 bg-warn/10 px-4 py-2 text-[12px] text-warn">
					No Hevy API key yet — <a class="underline" href="/settings">add it in Settings</a>, then run a full sync.
				</div>
			{/if}
			{#if sync?.lastError && !syncing}
				<div class="border-t border-bad/30 bg-bad/10 px-4 py-2 text-[12px] text-bad">
					Last sync error: {sync.lastError}
				</div>
			{/if}
		</header>

		<main class="mx-auto max-w-6xl px-4 py-6">{@render children()}</main>

		<!-- [AI - BEGIN] QOL #8: shortcuts are invisible unless they are written down. -->
		<footer class="mx-auto max-w-6xl px-4 pb-6 text-[11px] leading-relaxed text-fg-faint">
			Shortcuts — <kbd class="rounded border border-line bg-ink-2 px-1 font-mono">/</kbd> search ·
			<kbd class="rounded border border-line bg-ink-2 px-1 font-mono">s</kbd> update mirror ·
			<kbd class="rounded border border-line bg-ink-2 px-1 font-mono">g</kbd> +
			<kbd class="rounded border border-line bg-ink-2 px-1 font-mono">d h e r c s</kbd> jump
		</footer>
		<!-- [AI - END] -->
	</div>
{/if}
