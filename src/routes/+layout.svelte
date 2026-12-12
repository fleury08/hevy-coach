<!-- [AI ASSISTED CODE] App shell: nav + live sync control. -->
<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';

	let { data, children } = $props();

	// The sign-in screen stands alone: nav links there just bounce back to the gate.
	const bare = $derived(page.url.pathname.replace(/\/+$/, '') === '/login');

	const links = [
		{ href: '/', label: 'Dashboard' },
		{ href: '/history', label: 'History' },
		{ href: '/exercises', label: 'Exercises' },
		{ href: '/routines', label: 'Routines' },
		{ href: '/coach', label: 'Coach' },
		{ href: '/settings', label: 'Settings' }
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
							class="rounded-md px-2.5 py-1.5 text-[13px] transition-colors {page.url.pathname === link.href
								? 'bg-ink-3 text-accent'
								: 'text-fg-dim hover:bg-ink-2 hover:text-fg'}"
						>
							{link.label}
						</a>
					{/each}
				</nav>

				<div class="flex items-center gap-2">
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
	</div>
{/if}
