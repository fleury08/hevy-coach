<!-- [AI ASSISTED CODE] Full session history with set-level drill-down. -->
<script lang="ts">
	import { goto } from '$app/navigation';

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
	// [AI - BEGIN] Filters are restored from the URL so a shared or reloaded link shows the
	// same list the server rendered, instead of silently clearing the query.
	// svelte-ignore state_referenced_locally
	let q = $state(data.q ?? '');
	// svelte-ignore state_referenced_locally
	let muscle = $state(data.muscle ?? '');
	// svelte-ignore state_referenced_locally
	let days = $state<string>(data.days ?? 'all');
	// svelte-ignore state_referenced_locally
	let today = $state<string>(data.today ?? new Date().toISOString().slice(0, 10));

	// Cut-off as a calendar date in the user's timezone, so an evening session is not
	// dropped by UTC rounding.
	function sinceDate(n: number): string {
		const dt = new Date(`${today}T00:00:00Z`);
		dt.setUTCDate(dt.getUTCDate() - n);
		return dt.toISOString().slice(0, 10);
	}
	// [AI - END]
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
		// [AI - BEGIN] date chips ride on the existing `since` filter of /api/workouts
		if (days !== 'all') params.set('since', sinceDate(Number(days)));
		// [AI - END]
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

	// [AI - BEGIN] Live search: any filter change refetches after a short debounce.
	let firstFilterRun = true;
	$effect(() => {
		void q;
		void muscle;
		void days;
		if (firstFilterRun) {
			firstFilterRun = false;
			return;
		}
		const t = setTimeout(() => void applyFilters(true), 300);
		return () => clearTimeout(t);
	});
	// [AI - END]

	// Keep the URL in sync so a filtered view survives a reload.
	// [AI - BEGIN]
	// Shallow `goto` rather than `history.replaceState`: Kit owns the history entry, and
	// the raw call triggers its history_api_conflict warning. Debounced so typing does not
	// rewrite the URL per keystroke; the first run is skipped because the URL already
	// matches the seeded filters.
	let firstUrlRun = true;
	$effect(() => {
		void q;
		void muscle;
		void days;
		if (firstUrlRun) {
			firstUrlRun = false;
			return;
		}
		const params = new URLSearchParams();
		if (q.trim()) params.set('q', q.trim());
		if (muscle) params.set('muscle', muscle);
		if (days !== 'all') params.set('days', days);
		const qs = params.toString();
		const t = setTimeout(() => void goto(qs ? `/history?${qs}` : '/history', { shallow: true, replace: true }), 300);
		return () => clearTimeout(t);
	});
	// [AI - END]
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
		class="rounded-md border border-line bg-ink-2 px-2.5 py-2 text-[13px] text-fg-dim outline-none focus:border-line-2"
	>
		<option value="">All muscles</option>
		{#each data.muscles as m}
			<option value={m}>{m}</option>
		{/each}
	</select>
	<!-- [AI - BEGIN] Quick date ranges; the search box and muscle select now filter live. -->
	<div class="flex items-center gap-1">
		{#each [['all', 'All'], ['7', '7d'], ['30', '30d'], ['90', '90d']] as [val, label]}
			<button
				onclick={() => (days = val)}
				class="rounded-md border px-2 py-1.5 text-[11px] tabular transition-colors {days === val
					? 'border-accent/50 bg-accent/10 text-accent'
					: 'border-line text-fg-dim hover:border-line-2 hover:text-fg'}"
			>
				{label}
			</button>
		{/each}
	</div>
	<!-- [AI - END] -->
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
