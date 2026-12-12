<!-- [AI ASSISTED CODE] -->
<script lang="ts">
	let {
		label,
		value,
		sub = null,
		tone = 'default'
	}: {
		label: string;
		value: string | number;
		sub?: string | null;
		tone?: 'default' | 'accent' | 'warn' | 'bad';
	} = $props();

	const TONE = {
		default: 'text-fg',
		accent: 'text-accent',
		warn: 'text-warn',
		bad: 'text-bad'
	} as const;
	const toneClass = $derived(TONE[tone]);
</script>

<div class="rounded-lg border border-line bg-ink-2 px-3 py-2.5">
	<div class="text-[10px] font-medium uppercase tracking-[0.09em] text-fg-faint">{label}</div>
	<div class="mt-1 text-[20px] font-semibold leading-none tabular {toneClass}">{value}</div>
	{#if sub}<div class="mt-1.5 text-[11px] text-fg-dim">{sub}</div>{/if}
</div>
