<!-- [AI ASSISTED CODE] Hand-drawn SVG line chart for progression curves. -->
<script module lang="ts">
	export interface Point {
		label: string;
		value: number | null;
		hint?: string;
	}
</script>

<script lang="ts">
	let {
		points,
		height = 150,
		unit = 'kg',
		color = 'var(--color-accent)'
	}: {
		points: Point[];
		height?: number;
		unit?: string;
		color?: string;
	} = $props();

	const W = 700;
	const H = 200;
	const PAD = { top: 12, right: 10, bottom: 26, left: 34 };

	const values = $derived(points.map((p) => p.value).filter((v): v is number => v !== null));
	const min = $derived(values.length ? Math.min(...values) : 0);
	const max = $derived(values.length ? Math.max(...values) : 1);
	const span = $derived(Math.max(0.5, max - min));
	// Leave headroom so the curve isn't glued to the top edge.
	const lo = $derived(min - span * 0.15);
	const hi = $derived(max + span * 0.15);

	function x(i: number): number {
		const innerW = W - PAD.left - PAD.right;
		if (points.length <= 1) return PAD.left + innerW / 2;
		return PAD.left + (i / (points.length - 1)) * innerW;
	}

	const y = (v: number) => {
		const innerH = H - PAD.top - PAD.bottom;
		return PAD.top + (1 - (v - lo) / (hi - lo || 1)) * innerH;
	};

	const path = $derived.by(() => {
		let d = '';
		let started = false;
		points.forEach((p, i) => {
			if (p.value === null) return;
			const px = x(i);
			const py = y(p.value);
			d += `${started ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)} `;
			started = true;
		});
		return d.trim();
	});

	const dots = $derived(points.map((p, i) => ({ px: x(i), py: p.value === null ? null : y(p.value), p })).filter((d) => d.py !== null));
</script>

<div style:height={`${height}px`} class="w-full">
	<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" class="h-full w-full overflow-visible">
		{#each [0, 0.5, 1] as f}
			<line
				x1={PAD.left}
				x2={W - PAD.right}
				y1={PAD.top + f * (H - PAD.top - PAD.bottom)}
				y2={PAD.top + f * (H - PAD.top - PAD.bottom)}
				stroke="var(--color-line)"
				stroke-width="1"
				vector-effect="non-scaling-stroke"
			/>
		{/each}
		<text x={4} y={y(hi) + 4} fill="var(--color-fg-faint)" font-size="11">{Math.round(hi)}</text>
		<text x={4} y={y(lo) + 4} fill="var(--color-fg-faint)" font-size="11">{Math.round(lo)}</text>

		{#if path}
			<path
				d={path}
				fill="none"
				stroke={color}
				stroke-width="2"
				stroke-linejoin="round"
				stroke-linecap="round"
				vector-effect="non-scaling-stroke"
			/>
		{/if}

		{#each dots as dot}
			<circle cx={dot.px} cy={dot.py} r="3" fill="var(--color-ink)" stroke={color} stroke-width="2" vector-effect="non-scaling-stroke">
				<title>{dot.p.hint ?? `${dot.p.label}: ${dot.p.value}${unit}`}</title>
			</circle>
		{/each}

		{#each points as p, i}
			{#if i % Math.ceil(points.length / 6 || 1) === 0}
				<text x={x(i)} y={H - 6} fill="var(--color-fg-faint)" font-size="10" text-anchor="middle">
					{p.label.slice(5)}
				</text>
			{/if}
		{/each}
	</svg>
</div>
