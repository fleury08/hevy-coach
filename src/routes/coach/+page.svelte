<!-- [AI ASSISTED CODE] Coach chat plus a peek at the memory that feeds it. -->
<script lang="ts">
	import CoachChat from '#lib/components/CoachChat.svelte';

	let { data } = $props();

	let memory = $state<string | null>(null);
	let loadingMemory = $state(false);
	let showMemory = $state(false);

	async function loadMemory() {
		loadingMemory = true;
		try {
			const res = await fetch('/api/memory');
			if (res.ok) {
				const body = await res.json();
				memory = body.markdown;
			}
		} finally {
			loadingMemory = false;
		}
	}

	function toggleMemory() {
		showMemory = !showMemory;
		if (showMemory && !memory) void loadMemory();
	}
</script>

{#if !data.hasKey}
	<div class="mb-4 rounded-lg border border-warn/40 bg-warn/10 p-4">
		<h2 class="text-[14px] font-semibold text-warn">No LLM configured</h2>
		<p class="mt-1.5 text-[12.5px] leading-relaxed text-fg-dim">
			The coach needs a chat model. Point <span class="font-mono text-[11px]">LLM_BASE_URL</span> at any
			OpenAI-compatible endpoint — OpenAI, OpenRouter, Ollama
			(<span class="font-mono text-[11px]">http://localhost:11434/v1</span>) or LM Studio — and set a key in
			<a class="text-accent underline" href="/settings">Settings</a>.
		</p>
	</div>
{/if}

<CoachChat model={data.model} />

<div class="mt-4 rounded-lg border border-line bg-ink-2">
	<button
		onclick={toggleMemory}
		class="flex w-full items-center justify-between px-3 py-2.5 text-left text-[12px] text-fg-dim transition-colors hover:text-fg"
	>
		<span>What the coach currently knows (memory pack)</span>
		<span class="text-fg-faint">{showMemory ? '−' : '+'}</span>
	</button>
	{#if showMemory}
		<div class="border-t border-line px-3 py-3">
			{#if loadingMemory}
				<p class="text-[12px] text-fg-faint">Building…</p>
			{:else}
				<pre class="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-fg-dim">{memory}</pre>
			{/if}
		</div>
	{/if}
</div>
