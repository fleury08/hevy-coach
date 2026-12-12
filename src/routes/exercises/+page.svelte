<!-- [AI ASSISTED CODE] Exercise library: what you have actually trained, and how it moved. -->
<script lang="ts">
	import { goto } from '$app/navigation';

	interface Item {
		id: string;
		title: string;
		muscle: string | null;
		sessions: number;
		lastPerformed: string | null;
		load: string | null;
		oneRm: number | null;
		delta: number | null;
	}

	let { data } = $props();

	function fromSummary(r: Record<string, any>): Item {
		return {
			id: r.exercise_template_id,
			title: r.title,
			muscle: r.primary_muscle_group,
			sessions: r.sessions,
			lastPerformed: r.last_performed,
			load: r.last_weight_kg !== null ? `${r.last_weight_kg} × ${r.last_reps ?? '?'}` : null,
			oneRm: r.est_1rm_kg,
			delta: r.est_1rm_kg !== null && r.prev_1rm_kg !== null ? r.est_1rm_kg - r.prev_1rm_kg : null
		};
	}

	// Trained exercises come from the server; searches replace the list client-side.
	// svelte-ignore state_referenced_locally
	let items = $state<Item[]>(data.rows.map(fromSummary));
	// [AI - BEGIN] Filters are restored from the URL so a shared link shows what it filtered.
	// svelte-ignore state_referenced_locally
	let q = $state(data.q ?? '');
	// svelte-ignore state_referenced_locally
	let muscle = $state(data.muscle ?? '');
	// [AI - END]
	let searching = $state(false);
	let mode = $state<'summary' | 'search'>('summary');

	// [AI - BEGIN] Live search: query/muscle changes refetch after a short debounce.
	// A shared ?q= link gets plain summaries from the server, so the first run performs
	// the search instead of being skipped.
	let firstSearchRun = true;
	$effect(() => {
		void q;
		void muscle;
		if (firstSearchRun) {
			firstSearchRun = false;
			if (q.trim()) void runSearch();
			return;
		}
		const t = setTimeout(() => void runSearch(), 300);
		return () => clearTimeout(t);
	});
	// [AI - END]

	// [AI - BEGIN] Mirror the filters into the URL (shallow, so `load` is not re-run).
	let firstUrlRun = true;
	$effect(() => {
		void q;
		void muscle;
		if (firstUrlRun) {
			firstUrlRun = false;
			return;
		}
		const params = new URLSearchParams();
		if (q.trim()) params.set('q', q.trim());
		if (muscle) params.set('muscle', muscle);
		const qs = params.toString();
		const t = setTimeout(
			() => void goto(qs ? `/exercises?${qs}` : '/exercises', { shallow: true, replace: true }),
			300
		);
		return () => clearTimeout(t);
	});
	// [AI - END]

	async function runSearch() {
		searching = true;
		try {
			const params = new URLSearchParams();
			if (q.trim()) params.set('q', q.trim());
			if (muscle) params.set('muscle', muscle);
			params.set('limit', '150');
			const res = await fetch(`/api/exercises?${params}`);
			if (!res.ok) return;
			const body = await res.json();
			mode = body.mode;
			items = body.rows.map((r: Record<string, any>) =>
				body.mode === 'search'
					? {
							id: r.id,
							title: r.title,
							muscle: r.primary_muscle_group ?? r.muscle_group,
							sessions: r.sessions ?? 0,
							lastPerformed: r.last_performed,
							load: null,
							oneRm: null,
							delta: null
						}
					: fromSummary(r)
			);
		} finally {
			searching = false;
		}
	}

	function deltaLabel(d: number | null): string {
		if (d === null) return '';
		if (d > 0.5) return `▲ ${d}`;
		if (d < -0.5) return `▼ ${Math.abs(d)}`;
		return '–';
	}
</script>

<div class="mb-4 flex flex-wrap items-center gap-2">
	<!-- [AI - BEGIN] QOL #8: `/` in the layout focuses whatever carries `data-search-input`. -->
	<input
		bind:value={q}
		data-search-input
		onkeydown={(e) => e.key === 'Enter' && runSearch()}
		placeholder="Search the exercise library…"
		class="min-w-[220px] flex-1 rounded-md border border-line bg-ink-2 px-3 py-2 text-[13px] outline-none placeholder:text-fg-faint focus:border-line-2"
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
	<!-- [AI - BEGIN] search runs live (debounced) — Enter still applies immediately -->
	{#if searching}
		<span class="text-[11px] text-fg-faint">Searching…</span>
	{/if}
	<!-- [AI - END] -->
	<span class="text-[12px] text-fg-faint">
		{mode === 'search' ? 'library match' : 'trained exercises'} · {items.length}
	</span>
</div>

<div class="overflow-hidden rounded-lg border border-line bg-ink-2">
	<table class="w-full text-left text-[12px]">
		<thead class="border-b border-line text-[10px] uppercase tracking-[0.08em] text-fg-faint">
			<tr>
				<th class="px-3 py-2 font-medium">Exercise</th>
				<th class="px-3 py-2 font-medium">Muscle</th>
				<th class="px-3 py-2 text-right font-medium">Sessions</th>
				<th class="px-3 py-2 text-right font-medium">Last load</th>
				<th class="px-3 py-2 text-right font-medium">Est 1RM</th>
				<th class="px-3 py-2 text-right font-medium">Trend</th>
				<th class="px-3 py-2 text-right font-medium">Last done</th>
			</tr>
		</thead>
		<tbody class="divide-y divide-line">
			{#each items as it (it.id)}
				<tr class="transition-colors hover:bg-ink-3">
					<td class="px-3 py-2">
						<a href="/exercises/{it.id}" class="text-fg hover:text-accent">{it.title}</a>
					</td>
					<td class="px-3 py-2 capitalize text-fg-dim">{it.muscle ?? '—'}</td>
					<td class="px-3 py-2 text-right tabular text-fg-dim">{it.sessions}</td>
					<td class="px-3 py-2 text-right tabular text-fg-dim">{it.load ?? '—'}</td>
					<td class="px-3 py-2 text-right tabular text-fg">{it.oneRm ?? '—'}</td>
					<td
						class="px-3 py-2 text-right tabular"
						class:text-ok={it.delta !== null && it.delta > 0.5}
						class:text-bad={it.delta !== null && it.delta < -0.5}
						class:text-fg-faint={it.delta === null || Math.abs(it.delta) <= 0.5}
					>
						{deltaLabel(it.delta)}
					</td>
					<td class="px-3 py-2 text-right tabular text-fg-faint">{it.lastPerformed ?? 'never'}</td>
				</tr>
			{:else}
				<tr>
					<td colspan="7" class="px-3 py-4 text-fg-faint">Nothing found.</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<p class="mt-3 text-[11px] leading-relaxed text-fg-faint">
	Est 1RM uses the Epley formula on your heaviest effective set each session (warmups excluded, sets above 20
	reps ignored). Trend compares the latest session with the one 4 sessions earlier.
</p>
