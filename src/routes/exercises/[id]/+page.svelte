<!-- [AI ASSISTED CODE] Single exercise: progression curve plus every logged session. -->
<script lang="ts">
	import LineChart from '#lib/components/LineChart.svelte';

	let { data } = $props();
	// svelte-ignore state_referenced_locally
	const card = data.card;
	const prog = card.progression;

	const points = $derived(
		prog.map((p: { date: string; est_1rm_kg: number | null; best_weight_kg: number | null; best_reps: number | null }) => ({
			label: p.date,
			value: p.est_1rm_kg,
			hint: `${p.date}: ${p.best_weight_kg ?? '—'} kg × ${p.best_reps ?? '—'} → est 1RM ${p.est_1rm_kg ?? '—'}`
		}))
	);

	const latest = $derived(prog.length ? prog[prog.length - 1] : null);
	const first = $derived(prog.length ? prog[0] : null);
	const change = $derived(
		latest?.est_1rm_kg != null && first?.est_1rm_kg != null
			? Math.round((latest.est_1rm_kg - first.est_1rm_kg) * 10) / 10
			: null
	);
</script>

<div class="mb-4 flex flex-wrap items-center gap-2 text-[12px] text-fg-faint">
	<a href="/exercises" class="hover:text-accent">← Exercises</a>
	<span>/</span>
	<span class="text-fg-dim">{card.template.title}</span>
</div>

<section class="rounded-lg border border-line bg-ink-2 p-4">
	<div class="flex flex-wrap items-start gap-4">
		{#if card.template.thumbnail_url}
			<img
				src={card.template.thumbnail_url}
				alt={card.template.title}
				class="h-16 w-16 rounded-md border border-line bg-ink object-cover"
			/>
		{/if}
		<div class="flex-1">
			<h1 class="text-lg font-semibold tracking-tight">{card.template.title}</h1>
			<div class="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
				{#if card.template.primary_muscle_group}
					<span class="rounded bg-ink-3 px-2 py-0.5 capitalize text-accent">{card.template.primary_muscle_group}</span>
				{/if}
				{#each card.template.secondary_muscle_groups as m}
					<span class="rounded bg-ink-3 px-2 py-0.5 capitalize text-fg-dim">{m}</span>
				{/each}
				{#if card.template.equipment}
					<span class="rounded bg-ink-3 px-2 py-0.5 capitalize text-fg-faint">{card.template.equipment}</span>
				{/if}
				{#if card.template.is_custom}
					<span class="rounded bg-ink-3 px-2 py-0.5 text-fg-faint">custom</span>
				{/if}
			</div>
		</div>
		<div class="text-right">
			<div class="text-[10px] uppercase tracking-[0.08em] text-fg-faint">est 1RM</div>
			<div class="text-[22px] font-semibold tabular text-accent">{latest?.est_1rm_kg ?? '—'}</div>
			{#if change !== null}
				<div class="text-[11px] tabular {change > 0 ? 'text-ok' : change < 0 ? 'text-bad' : 'text-fg-faint'}">
					{change > 0 ? '+' : ''}{change} since {first?.date}
				</div>
			{/if}
		</div>
	</div>

	<div class="mt-4">
		{#if points.length > 1}
			<LineChart {points} height={160} />
		{:else if points.length === 1}
			<p class="text-[12px] text-fg-faint">Only one session logged — not enough for a curve.</p>
		{:else}
			<p class="text-[12px] text-fg-faint">No sessions logged for this exercise yet.</p>
		{/if}
	</div>
</section>

<div class="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
	<section class="overflow-hidden rounded-lg border border-line bg-ink-2">
		<h2 class="border-b border-line px-3 py-2 text-[13px] font-semibold">Session log</h2>
		<table class="w-full text-left text-[12px]">
			<thead class="border-b border-line text-[10px] uppercase tracking-[0.08em] text-fg-faint">
				<tr>
					<th class="px-3 py-2 font-medium">Date</th>
					<th class="px-3 py-2 text-right font-medium">Top set</th>
					<th class="px-3 py-2 text-right font-medium">Est 1RM</th>
					<th class="px-3 py-2 text-right font-medium">Sets</th>
					<th class="px-3 py-2 text-right font-medium">Volume</th>
					<th class="px-3 py-2 text-right font-medium">RPE</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-line">
				{#each [...prog].reverse() as p (p.workout_id)}
					<tr>
						<td class="px-3 py-2">
							<a href="/history" class="tabular text-fg-dim hover:text-accent">{p.date}</a>
						</td>
						<td class="px-3 py-2 text-right tabular text-fg">
							{#if p.best_weight_kg !== null}{p.best_weight_kg} × {p.best_reps ?? '—'}{:else}{p.sets} sets{/if}
						</td>
						<td class="px-3 py-2 text-right tabular text-fg-dim">{p.est_1rm_kg ?? '—'}</td>
						<td class="px-3 py-2 text-right tabular text-fg-faint">{p.sets}</td>
						<td class="px-3 py-2 text-right tabular text-fg-faint">{p.total_volume} kg</td>
						<td class="px-3 py-2 text-right tabular text-accent">{p.avg_rpe ?? '—'}</td>
					</tr>
				{:else}
					<tr><td colspan="6" class="px-3 py-4 text-fg-faint">Nothing logged.</td></tr>
				{/each}
			</tbody>
		</table>
	</section>

	<section class="rounded-lg border border-line bg-ink-2 p-3.5">
		<h2 class="mb-2 text-[13px] font-semibold">Best sets</h2>
		<div class="space-y-1.5 text-[12px]">
			{#each data.records as r}
				<div class="flex justify-between gap-2">
					<span class="tabular text-fg-faint">{r.date}</span>
					<span class="tabular text-fg">{r.weight_kg} × {r.reps}</span>
				</div>
			{:else}
				<p class="text-[12px] text-fg-faint">No weighted sets recorded.</p>
			{/each}
		</div>
		<a
			href="/coach?prompt={encodeURIComponent(`Based on my logged history for ${card.template.title}, what should my next session be?`)}"
			class="mt-3 block rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-center text-[12px] text-accent transition-colors hover:bg-accent/20"
		>
			Ask the coach about this lift →
		</a>
	</section>
</div>
