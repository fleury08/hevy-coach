<!-- [AI ASSISTED CODE] Everything the coach proposed, plus the routines already in Hevy. -->
<script lang="ts">
	import DraftCard, { type Draft } from '#lib/components/DraftCard.svelte';

	// [AI - BEGIN] Shape of a mirrored routine as the template needs it (defined locally so
	// this client file never imports from $lib/server).
	interface RoutineItem {
		id: string;
		title: string;
		exerciseCount: number;
		setCount: number;
		hidden?: boolean;
		exercises: Array<{
			title: string;
			rest_seconds?: number | null;
			notes?: string | null;
			sets?: Array<{
				type?: string;
				weight_kg?: number | null;
				reps?: number | null;
				rep_range?: { start: number; end: number } | null;
			}>;
		}>;
	}
	// [AI - END]

	let { data } = $props();

	// svelte-ignore state_referenced_locally
	let drafts = $state<Draft[]>(data.drafts);
	// [AI - BEGIN]
	// svelte-ignore state_referenced_locally
	let hiddenDrafts = $state<Draft[]>(data.hiddenDrafts);
	let showHidden = $state(false);
	// svelte-ignore state_referenced_locally
	let routines = $state<RoutineItem[]>(data.routines);
	// svelte-ignore state_referenced_locally
	let hiddenRoutines = $state<RoutineItem[]>(data.hiddenRoutines);
	let showHiddenRoutines = $state(false);
	// [AI - END]
	let routineOpen = $state<string | null>(null);
	let tab = $state<'drafts' | 'hevy'>('drafts');

	const pending = $derived(drafts.filter((d) => d.status === 'pending'));
	const history = $derived(drafts.filter((d) => d.status !== 'pending'));

	// [AI - BEGIN]
	/** Moves a draft between the visible and the hidden list after a successful PATCH. */
	function onHide(next: Draft): void {
		drafts = drafts.filter((d) => d.id !== next.id);
		hiddenDrafts = hiddenDrafts.filter((d) => d.id !== next.id);
		if (next.hidden) hiddenDrafts = [next, ...hiddenDrafts];
		else drafts = [next, ...drafts];
	}

	/** Drops the draft from both lists — the row is gone from the database too. */
	function onRemove(target: Draft): void {
		drafts = drafts.filter((d) => d.id !== target.id);
		hiddenDrafts = hiddenDrafts.filter((d) => d.id !== target.id);
	}

	/** Hides a mirrored routine in this app only — the routine itself stays in Hevy. */
	async function hideRoutine(r: RoutineItem): Promise<void> {
		const res = await fetch(`/api/routines/${r.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hidden: true })
		});
		if (!res.ok) return;
		routines = routines.filter((x) => x.id !== r.id);
		hiddenRoutines = [{ ...r, hidden: true }, ...hiddenRoutines];
		if (routineOpen === r.id) routineOpen = null;
	}

	/** Shows a locally hidden mirrored routine again. */
	async function unhideRoutine(r: RoutineItem): Promise<void> {
		const res = await fetch(`/api/routines/${r.id}`, {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hidden: false })
		});
		if (!res.ok) return;
		hiddenRoutines = hiddenRoutines.filter((x) => x.id !== r.id);
		routines = [{ ...r, hidden: false }, ...routines];
	}
	// [AI - END]

	function setLabel(s: {
		weight_kg?: number | null;
		reps?: number | null;
		rep_range?: { start: number; end: number } | null;
	}): string {
		const reps = s.rep_range ? `${s.rep_range.start}–${s.rep_range.end}` : (s.reps ?? '—');
		return s.weight_kg != null ? `${s.weight_kg} kg × ${reps}` : `${reps}`;
	}
</script>

<div class="mb-4 flex items-center gap-2">
	<button
		onclick={() => (tab = 'drafts')}
		class="rounded-md px-3 py-1.5 text-[12px] {tab === 'drafts' ? 'bg-ink-3 text-accent' : 'text-fg-dim hover:text-fg'}"
	>
		Coach drafts ({drafts.length})
	</button>
	<button
		onclick={() => (tab = 'hevy')}
		class="rounded-md px-3 py-1.5 text-[12px] {tab === 'hevy' ? 'bg-ink-3 text-accent' : 'text-fg-dim hover:text-fg'}"
	>
		In Hevy ({routines.length})
	</button>
	<a
		href="/coach"
		class="ml-auto rounded-md border border-accent/40 bg-accent/10 px-3 py-1.5 text-[12px] text-accent transition-colors hover:bg-accent/20"
	>
		Ask for a new program →
	</a>
</div>

{#if tab === 'drafts'}
	{#if pending.length}
		<div class="mb-2 text-[11px] uppercase tracking-[0.08em] text-fg-faint">Waiting for your approval</div>
		<div class="space-y-3">
			{#each pending as d (d.id)}
				<DraftCard draft={d} onchange={(next) => (drafts = drafts.map((x) => (x.id === next.id ? next : x)))} />
			{/each}
		</div>
	{:else}
		<p class="rounded-lg border border-line bg-ink-2 px-3 py-4 text-[12.5px] text-fg-dim">
			No drafts waiting. Ask the coach for a program — it lands here as a draft you can push to Hevy.
		</p>
	{/if}

	{#if history.length}
		<div class="mb-2 mt-5 text-[11px] uppercase tracking-[0.08em] text-fg-faint">Earlier</div>
		<div class="space-y-3 opacity-80">
			{#each history as d (d.id)}
				<DraftCard draft={d} compact onhide={onHide} onremove={onRemove} />
			{/each}
		</div>
	{/if}

	<!-- [AI - BEGIN] Hidden drafts are out of the way but restorable — nothing is thrown away. -->
	{#if hiddenDrafts.length}
		<button
			onclick={() => (showHidden = !showHidden)}
			class="mt-5 flex w-full items-center justify-between rounded-md px-1 py-1 text-[11px] uppercase tracking-[0.08em] text-fg-faint transition-colors hover:text-fg"
		>
			<span>Hidden ({hiddenDrafts.length})</span>
			<span class="text-[12px]">{showHidden ? '−' : '+'}</span>
		</button>
		{#if showHidden}
			<div class="mt-2 space-y-3 opacity-60">
				{#each hiddenDrafts as d (d.id)}
					<DraftCard draft={d} compact onhide={onHide} onremove={onRemove} />
				{/each}
			</div>
		{/if}
	{/if}
	<!-- [AI - END] -->
{:else}
	<div class="space-y-2">
		{#each routines as r (r.id)}
			<div class="rounded-lg border border-line bg-ink-2">
				<div class="flex items-stretch">
					<button
						onclick={() => (routineOpen = routineOpen === r.id ? null : r.id)}
						class="flex flex-1 items-baseline gap-3 px-3 py-2.5 text-left transition-colors hover:bg-ink-3"
					>
						<span class="flex-1 truncate text-[13px] font-medium text-fg">{r.title}</span>
						<span class="tabular text-[11px] text-fg-faint">{r.exerciseCount} ex · {r.setCount} sets</span>
						<span class="text-[11px] text-fg-faint">{routineOpen === r.id ? '−' : '+'}</span>
					</button>
					<!-- [AI - BEGIN] Local-only hide — the routine stays in the Hevy account. -->
					<button
						onclick={() => void hideRoutine(r)}
						title="Hide from this list (stays in Hevy)"
						class="border-l border-line px-2.5 text-[11px] text-fg-faint transition-colors hover:bg-ink-3 hover:text-fg"
					>
						hide
					</button>
					<!-- [AI - END] -->
				</div>
				{#if routineOpen === r.id}
					<div class="space-y-2 border-t border-line px-3 py-3">
						{#each r.exercises as ex, i (i)}
							<div>
								<div class="flex flex-wrap items-baseline gap-2">
									<span class="text-[12.5px] font-medium text-fg">{ex.title}</span>
									{#if ex.rest_seconds}<span class="text-[10px] text-fg-faint">rest {ex.rest_seconds}s</span>{/if}
								</div>
								<div class="mt-1 flex flex-wrap gap-1.5">
									{#each ex.sets ?? [] as s, j (j)}
										<span class="rounded border border-line-2 bg-ink px-1.5 py-0.5 text-[11px] tabular text-fg-dim">
											{#if s.type !== 'normal'}<span class="text-warn uppercase">{s.type}</span> {/if}
											{setLabel(s)}
										</span>
									{/each}
								</div>
								{#if ex.notes}<p class="mt-1 text-[11px] text-fg-faint">{ex.notes}</p>{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			<p class="text-[12.5px] text-fg-faint">No routines mirrored yet — run a full sync.</p>
		{/each}
	</div>

	<!-- [AI - BEGIN] Locally hidden routines are restorable; full sync prunes rows deleted upstream. -->
	{#if hiddenRoutines.length}
		<button
			onclick={() => (showHiddenRoutines = !showHiddenRoutines)}
			class="mt-4 flex w-full items-center justify-between rounded-md px-1 py-1 text-[11px] uppercase tracking-[0.08em] text-fg-faint transition-colors hover:text-fg"
		>
			<span>Hidden ({hiddenRoutines.length})</span>
			<span class="text-[12px]">{showHiddenRoutines ? '−' : '+'}</span>
		</button>
		{#if showHiddenRoutines}
			<div class="mt-2 space-y-2 opacity-60">
				{#each hiddenRoutines as r (r.id)}
					<div class="flex items-center rounded-lg border border-line bg-ink-2">
						<span class="flex-1 truncate px-3 py-2.5 text-[13px] text-fg-dim">{r.title}</span>
						<span class="tabular text-[11px] text-fg-faint">{r.exerciseCount} ex · {r.setCount} sets</span>
						<button
							onclick={() => void unhideRoutine(r)}
							title="Show in the list again"
							class="ml-2 border-l border-line px-2.5 py-2.5 text-[11px] text-fg-dim transition-colors hover:bg-ink-3 hover:text-accent"
						>
							unhide
						</button>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
	<!-- [AI - END] -->
{/if}
