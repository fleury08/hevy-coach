<!-- [AI ASSISTED CODE] Dashboard: what the mirror knows about you right now. -->
<script lang="ts">
	import StatCard from '#lib/components/StatCard.svelte';
	import BarChart from '#lib/components/BarChart.svelte';
	import MuscleGrid from '#lib/components/MuscleGrid.svelte';
	// [AI - BEGIN] QOL #11: recent sessions expand to the same set-level detail as /history.
	import SessionDetail, { type SessionDetailView } from '#lib/components/SessionDetail.svelte';
	// [AI - END]

	let { data } = $props();

	// svelte-ignore state_referenced_locally
	const ov = data.overview;
	const empty = ov.workouts === 0;

	// [AI - BEGIN]
	let open = $state<string | null>(null);
	let details = $state<Record<string, SessionDetailView>>({});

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
			/* leave the panel on "Loading…" rather than throwing into the page */
		}
	}
	// [AI - END]

	const bars = $derived(
		data.weekly.map((w: { week_start: string; working_sets: number; tonnage: number; sessions: number }) => ({
			label: w.week_start.slice(5),
			value: w.working_sets,
			hint: `${w.week_start}: ${w.sessions} sessions · ${w.working_sets} sets · ${Math.round(w.tonnage)} kg`
		}))
	);

	function ago(date: string | null): string {
		if (!date) return '—';
		const days = Math.round((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86400000);
		if (days === 0) return 'today';
		if (days === 1) return 'yesterday';
		return `${days} days ago`;
	}
</script>

<!-- [AI - BEGIN] The coach already warns about a stale mirror; make it visible to the user too. -->
{#if data.staleDays !== null && data.staleDays > 1}
	<div class="mb-4 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[12px] text-warn">
		Mirror is {data.staleDays} day{data.staleDays === 1 ? '' : 's'} stale
		{data.lastSync ? `(last sync {data.lastSync.slice(0, 10)})` : ''} — press
		<span class="font-semibold">Update</span> in the top bar to refresh before asking the coach for numbers.
	</div>
{/if}
<!-- [AI - END] -->

{#if empty}
	<section class="rounded-lg border border-line bg-ink-2 p-6">
		<h1 class="text-xl font-semibold tracking-tight">No workouts mirrored yet</h1>
		<p class="mt-2 max-w-xl text-[13px] leading-relaxed text-fg-dim">
			This app keeps a local copy of your Hevy history and turns it into working memory for the coach.
			Hevy needs a Pro account for API access.
		</p>
		<ol class="mt-4 space-y-1.5 text-[13px] text-fg-dim">
			<li>1 · Add your Hevy API key in <a class="text-accent underline" href="/settings">Settings</a> (generated under Hevy → Settings → Developer).</li>
			<li>2 · Run <span class="font-mono text-[12px] text-fg">Full sync</span> in the top bar.</li>
			<li>3 · Add an LLM key in Settings, then talk to the <a class="text-accent underline" href="/coach">Coach</a>.</li>
		</ol>
	</section>
{:else}
	<div class="mb-5 flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-xl font-semibold tracking-tight">{data.athlete ?? 'Your training'}</h1>
			<p class="mt-1 text-[12.5px] text-fg-dim">
				{ov.workouts} sessions since {ov.firstWorkout} · last one {ago(ov.lastWorkout)} · memory pack
				≈ {data.memoryTokens} tokens
			</p>
		</div>
		<a
			href="/coach"
			class="rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-[12px] font-medium text-accent transition-colors hover:bg-accent/20"
		>
			Ask the coach →
		</a>
	</div>

	<div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
		<StatCard label="Sessions" value={ov.workouts} sub={`${ov.sessionsLast28d} in 28 days`} />
		<StatCard label="Working sets" value={ov.workingSets} sub={`≈ ${ov.avgSetsPerSession} per session`} />
		<StatCard label="Tonnage" value={`${(ov.tonnage / 1000).toFixed(1)} t`} sub={`${ov.totalDurationMinutes} min total`} />
		<StatCard label="Avg session" value={`${ov.avgDurationMinutes} min`} sub={`first: ${ov.firstWorkout ?? '—'}`} />
		<StatCard
			label="Days off"
			value={ov.gapDays ?? '—'}
			sub={`streak ${ov.streakDays} day${ov.streakDays === 1 ? '' : 's'}`}
			tone={ov.gapDays !== null && ov.gapDays > 7 ? 'warn' : 'default'}
		/>
		<StatCard
			label="Coach"
			value={data.llmReady ? 'ready' : 'no key'}
			sub={data.llmModel}
			tone={data.llmReady ? 'accent' : 'warn'}
		/>
	</div>

	<div class="mt-5 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
		<section class="rounded-lg border border-line bg-ink-2 p-3.5">
			<div class="mb-3 flex items-baseline justify-between">
				<h2 class="text-[13px] font-semibold">Weekly working sets</h2>
				<span class="text-[11px] text-fg-faint">last 12 weeks</span>
			</div>
			<BarChart {bars} height={130} />
		</section>

		<section class="rounded-lg border border-line bg-ink-2 p-3.5">
			<h2 class="mb-3 text-[13px] font-semibold">Personal records</h2>
			<div class="space-y-1.5">
				{#each data.records as r}
					<div class="flex items-baseline justify-between gap-2 text-[12px]">
						<span class="truncate text-fg-dim">{r.title}</span>
						<span class="shrink-0 tabular text-fg">
							{r.weight_kg} × {r.reps}
							{#if r.est_1rm_kg}<span class="text-fg-faint">· ~{Math.round(r.est_1rm_kg)} 1RM</span>{/if}
						</span>
					</div>
				{:else}
					<p class="text-[12px] text-fg-faint">No weighted sets logged yet.</p>
				{/each}
			</div>
		</section>
	</div>

	<section class="mt-5 rounded-lg border border-line bg-ink-2 p-3.5">
		<div class="mb-3 flex items-baseline justify-between">
			<h2 class="text-[13px] font-semibold">Weekly sets per muscle</h2>
			<a href="/exercises" class="text-[11px] text-fg-faint hover:text-accent">exercise detail →</a>
		</div>
		<MuscleGrid rows={data.muscleBalance} />
	</section>

	<section class="mt-5 rounded-lg border border-line bg-ink-2 p-3.5">
		<div class="mb-3 flex items-baseline justify-between">
			<h2 class="text-[13px] font-semibold">Recent sessions</h2>
			<a href="/history" class="text-[11px] text-fg-faint hover:text-accent">full history →</a>
		</div>
		<div class="divide-y divide-line">
			<!-- [AI - BEGIN] QOL #11: a row opens the set-level detail, same as /history. -->
			{#each data.recent as s (s.id)}
				<div>
					<button
						onclick={() => void toggle(s.id)}
						class="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-left text-[12px] transition-colors hover:bg-ink-3"
					>
						<span class="tabular text-fg-faint">{s.start_date}</span>
						<span class="flex-1 truncate font-medium text-fg">{s.title}</span>
						<span class="tabular text-fg-dim">{s.duration_minutes} min</span>
						<span class="tabular text-fg-dim">{s.working_sets} sets</span>
						<span class="tabular text-fg-dim">{Math.round(s.tonnage)} kg</span>
						{#if s.rpe_avg}<span class="tabular text-accent">RPE {s.rpe_avg}</span>{/if}
						<span class="text-fg-faint">{open === s.id ? '−' : '+'}</span>
					</button>
					{#if open === s.id}
						<div class="border-t border-line bg-ink px-3 py-3">
							<SessionDetail detail={details[s.id] ?? null} />
						</div>
					{/if}
				</div>
			{/each}
			<!-- [AI - END] -->
		</div>
	</section>
{/if}
