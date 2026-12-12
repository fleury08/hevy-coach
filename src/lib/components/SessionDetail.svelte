<!-- [AI - BEGIN]
	QOL quick win #11: the set-level drill-down, extracted from /history so the dashboard's
	recent sessions can expand to the same detail. `detail` is the `/api/workouts/[id]`
	payload; null means the fetch is still in flight.
-->
<script module lang="ts">
	export interface SessionSetRow {
		index: number;
		type: string;
		weight_kg: number | null;
		reps: number | null;
		rpe: number | null;
	}
	export interface SessionExerciseRow {
		title: string;
		muscle_group: string | null;
		notes: string | null;
		sets: SessionSetRow[];
	}
	export interface SessionDetailView {
		description: string | null;
		exerciseRows: SessionExerciseRow[];
	}
</script>

<script lang="ts">
	let { detail }: { detail: SessionDetailView | null } = $props();

	/** Alpha-tinted utilities can't be `class:` directive names, so build the chip classes here. */
	function setChipClass(type: string): string {
		return type === 'normal' ? 'border-line-2 text-fg-dim' : 'border-warn/40 text-warn';
	}
</script>

{#if detail}
	{#if detail.description}
		<p class="mb-2 text-[12px] italic text-fg-dim">{detail.description}</p>
	{/if}
	<div class="space-y-2.5">
		{#each detail.exerciseRows as ex, i (i)}
			<div class="rounded-md border border-line bg-ink-2 px-2.5 py-2">
				<div class="flex flex-wrap items-baseline gap-2">
					<span class="text-[13px] font-medium text-fg">{ex.title}</span>
					{#if ex.muscle_group}
						<span class="rounded bg-ink-3 px-1.5 py-0.5 text-[10px] capitalize text-fg-faint">{ex.muscle_group}</span>
					{/if}
				</div>
				<div class="mt-1.5 flex flex-wrap gap-1.5">
					{#each ex.sets as set, j (j)}
						<span class="rounded border px-1.5 py-0.5 text-[11px] tabular {setChipClass(set.type)}">
							{#if set.type !== 'normal'}<span class="uppercase">{set.type}</span> {/if}
							{#if set.weight_kg !== null}{set.weight_kg} kg × {/if}
							{set.reps ?? '—'}
							{#if set.rpe !== null}<span class="text-fg-faint">@{set.rpe}</span>{/if}
						</span>
					{/each}
				</div>
				{#if ex.notes}<p class="mt-1.5 text-[11px] text-fg-faint">{ex.notes}</p>{/if}
			</div>
		{:else}
			<p class="text-[12px] text-fg-faint">No exercises logged for this session.</p>
		{/each}
	</div>
{:else}
	<p class="text-[12px] text-fg-faint">Loading…</p>
{/if}
<!-- [AI - END] -->
