<!-- [AI ASSISTED CODE] Weekly set load per muscle group; neglect shows as empty cells. -->
<script module lang="ts">
	export interface MuscleRow {
		muscle_group: string;
		avgSetsPerWeek: number;
		setsThisWeek: number;
		daysSince: number | null;
		category: string;
	}
</script>

<script lang="ts">
	let { rows }: { rows: MuscleRow[] } = $props();

	const CAT_COLOR: Record<string, string> = {
		push: 'var(--color-push)',
		pull: 'var(--color-pull)',
		legs: 'var(--color-legs)',
		core: 'var(--color-accent)',
		conditioning: 'var(--color-fg-dim)',
		other: 'var(--color-fg-faint)'
	};

	// 20 sets/week is the practical top of the hypertrophy range.
	function intensity(setsPerWeek: number): number {
		return Math.min(1, setsPerWeek / 20);
	}
</script>

<div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
	{#each rows as row}
		{@const color = CAT_COLOR[row.category] ?? 'var(--color-fg-faint)'}
		{@const stale = row.daysSince !== null && row.daysSince > 10}
		<div class="relative overflow-hidden rounded-lg border bg-ink-2 px-2.5 py-2 {stale ? 'border-bad/50' : 'border-line'}">
			<div
				class="absolute inset-y-0 left-0"
				style:width={`${intensity(row.avgSetsPerWeek) * 100}%`}
				style:background={color}
				style:opacity="0.16"
			></div>
			<div class="relative">
				<div class="flex items-baseline justify-between gap-2">
					<span class="text-[12px] font-medium capitalize text-fg">{row.muscle_group}</span>
					<span class="text-[13px] font-semibold tabular" style:color={color}>
						{row.avgSetsPerWeek}
					</span>
				</div>
				<div class="mt-0.5 flex justify-between text-[10px] text-fg-faint">
					<span>sets / week</span>
					<span class={stale ? 'text-bad' : ''}>
						{row.daysSince === null ? 'never' : `${row.daysSince}d ago`}
					</span>
				</div>
			</div>
		</div>
	{/each}
</div>
