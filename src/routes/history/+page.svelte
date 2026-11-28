<!-- [AI ASSISTED CODE] Full session history with set-level drill-down. -->
<script lang="ts">
	interface SessionRow {
		id: string;
		title: string;
		start_date: string;
		start_time: string;
		duration_minutes: number;
		working_sets: number;
		tonnage: number;
		rpe_avg: number | null;
		exercises: number;
	}
	interface Detail {
		id: string;
		description: string | null;
		exerciseRows: Array<{
			title: string;
			muscle_group: string | null;
			notes: string | null;
			sets: Array<{ index: number; type: string; weight_kg: number | null; reps: number | null; rpe: number | null }>;
		}>;
	}

	let { data } = $props();

	// First page comes from the server; filtering and paging continue client-side.
	// svelte-ignore state_referenced_locally
	let rows = $state<SessionRow[]>(data.page.rows);
	// svelte-ignore state_referenced_locally
	let total = $state<number>(data.page.total);
	let q = $state('');
	let muscle = $state('');
	let loading = $state(false);
	let error = $state<string | null>(null);
	let open = $state<string | null>(null);
	let details = $state<Record<string, Detail>>({});

	async function applyFilters(reset = true) {
		loading = true;
		error = null;
		const params = new URLSearchParams();
		params.set('limit', '25');
		params.set('offset', reset ? '0' : String(rows.length));
		if (q.trim()) params.set('q', q.trim());
		if (muscle) params.set('muscle', muscle);
		try {
			const res = await fetch(`/api/workouts?${params}`);
			if (!res.ok) throw new Error((await res.json()).error ?? `Request failed (${res.status})`);
			const body = await res.json();
			rows = reset ? body.rows : [...rows, ...body.rows];
			total = body.total;
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			loading = false;
		}
	}

	/** Alpha-tinted utilities can't be `class:` directive names, so build the chip classes here. */
	function setChipClass(type: string): string {
		return type === 'normal' ? 'border-line-2 text-fg-dim' : 'border-warn/40 text-warn';
	}

	async function toggle(id: string) {
		if (open === id) {
			open = null;
			return;
		}
		open = id;
		if (details[id]) return;
		try {
			const res = await fetch(`/api/workouts/${id}`);
			if (res.ok) details[id] = await res.json();
		} catch {
			/* leave collapsed content empty */
		}
	}

	// Keep the URL in sync so a filtered view survives a reload.
	$effect(() => {
		const params = new URLSearchParams();
		if (q.trim()) params.set('q', q.trim());
		if (muscle) params.set('muscle', muscle);
		const qs = params.toString();
		history.replaceState(history.state, '', qs ? `/history?${qs}` : '/history');
	});
</script>

<div class="mb-4 flex flex-wrap items-center gap-2">
	<input
		bind:value={q}
		onkeydown={(e) => e.key === 'Enter' && applyFilters()}
		placeholder="Search workout or exercise…"
		class="min-w-[200px] flex-1 rounded-md border border-line bg-ink-2 px-3 py-2 text-[13px] outline-none placeholder:text-fg-faint focus:border-line-2"
	/>
	<select
		bind:value={muscle}
		onchange={() => applyFilters()}
		class="rounded-md border border-line bg-ink-2 px-2.5 py-2 text-[13px] text-fg-dim outline-none focus:border-line-2"
	>
		<option value="">All muscles</option>
		{#each data.muscles as m}
			<option value={m}>{m}</option>
		{/each}
	</select>
	<button
		onclick={() => applyFilters()}
		class="rounded-md bg-accent px-3 py-2 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim"
	>
		Filter
	</button>
	<span class="text-[12px] text-fg-faint tabular">{total} sessions</span>
</div>

{#if error}<div class="mb-3 rounded border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad">{error}</div>{/if}

<div class="divide-y divide-line rounded-lg border border-line bg-ink-2">
	{#each rows as s (s.id)}
		<div>
			<button
				onclick={() => toggle(s.id)}
				class="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2.5 text-left transition-colors hover:bg-ink-3"
			>
				<span class="tabular text-[11px] text-fg-faint">{s.start_date}</span>
				<span class="flex-1 truncate text-[13px] font-medium text-fg">{s.title}</span>
				<span class="tabular text-[11px] text-fg-dim">{s.exercises} ex</span>
				<span class="tabular text-[11px] text-fg-dim">{s.working_sets} sets</span>
				<span class="tabular text-[11px] text-fg-dim">{Math.round(s.tonnage)} kg</span>
				{#if s.rpe_avg}<span class="tabular text-[11px] text-accent">RPE {s.rpe_avg}</span>{/if}
				<span class="text-[11px] text-fg-faint">{open === s.id ? '−' : '+'}</span>
			</button>

			{#if open === s.id}
				<div class="border-t border-line bg-ink px-3 py-3">
					{#if details[s.id]}
						{#if details[s.id].description}
							<p class="mb-2 text-[12px] italic text-fg-dim">{details[s.id].description}</p>
						{/if}
						<div class="space-y-2.5">
							{#each details[s.id].exerciseRows as ex, i (i)}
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
							{/each}
						</div>
					{:else}
						<p class="text-[12px] text-fg-faint">Loading…</p>
					{/if}
				</div>
			{/if}
		</div>
	{:else}
		<p class="px-3 py-4 text-[13px] text-fg-faint">No sessions match those filters.</p>
	{/each}
</div>

{#if rows.length < total}
	<button
		onclick={() => applyFilters(false)}
		disabled={loading}
		class="mt-3 w-full rounded-md border border-line py-2 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg disabled:opacity-50"
	>
		{loading ? 'Loading…' : `Load ${Math.min(25, total - rows.length)} more`}
	</button>
{/if}
