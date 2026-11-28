<!-- [AI ASSISTED CODE] Everything the coach proposed, plus the routines already in Hevy. -->
<script lang="ts">
	import DraftCard, { type Draft } from '#lib/components/DraftCard.svelte';

	let { data } = $props();

	// svelte-ignore state_referenced_locally
	let drafts = $state<Draft[]>(data.drafts);
	let routineOpen = $state<string | null>(null);
	let tab = $state<'drafts' | 'hevy'>('drafts');

	const pending = $derived(drafts.filter((d) => d.status === 'pending'));
	const history = $derived(drafts.filter((d) => d.status !== 'pending'));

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
		In Hevy ({data.routines.length})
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
				<DraftCard draft={d} compact />
			{/each}
		</div>
	{/if}
{:else}
	<div class="space-y-2">
		{#each data.routines as r (r.id)}
			<div class="rounded-lg border border-line bg-ink-2">
				<button
					onclick={() => (routineOpen = routineOpen === r.id ? null : r.id)}
					class="flex w-full items-baseline gap-3 px-3 py-2.5 text-left transition-colors hover:bg-ink-3"
				>
					<span class="flex-1 truncate text-[13px] font-medium text-fg">{r.title}</span>
					<span class="tabular text-[11px] text-fg-faint">{r.exerciseCount} ex · {r.setCount} sets</span>
					<span class="text-[11px] text-fg-faint">{routineOpen === r.id ? '−' : '+'}</span>
				</button>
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
{/if}
