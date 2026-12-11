<!-- [AI ASSISTED CODE] CSS bars — crisp at any width, no chart library. -->
<script module lang="ts">
	export interface Bar {
		label: string;
		value: number;
		hint?: string;
	}
</script>

<script lang="ts">
	let {
		bars,
		height = 120,
		unit = '',
		accent = 'var(--color-accent)'
	}: {
		bars: Bar[];
		height?: number;
		unit?: string;
		accent?: string;
	} = $props();

	let max = $derived(Math.max(1, ...bars.map((b) => b.value)));
</script>

<div class="flex items-end gap-1.5" style:height={`${height}px`}>
	{#each bars as bar}
		<div class="group flex h-full flex-1 flex-col justify-end" title={bar.hint ?? `${bar.label}: ${bar.value}${unit}`}>
			<div
				class="w-full rounded-t transition-all group-hover:brightness-125"
				style:height={`${Math.max(2, (bar.value / max) * 100)}%`}
				style:background={bar.value > 0 ? accent : 'var(--color-line)'}
			></div>
		</div>
	{/each}
</div>
<div class="mt-1.5 flex gap-1.5">
	{#each bars as bar}
		<div class="flex-1 text-center text-[9px] leading-tight text-fg-faint tabular">{bar.label}</div>
	{/each}
</div>
