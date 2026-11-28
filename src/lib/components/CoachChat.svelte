<!-- [AI ASSISTED CODE] Streaming coach conversation with tool activity and inline routine drafts. -->
<script lang="ts">
	import DraftCard, { type Draft } from './DraftCard.svelte';
	import { renderMarkdown } from '#lib/markdown.js';
	import { page } from '$app/state';

	interface ToolNote {
		name: string;
		summary: string;
	}
	interface Msg {
		role: 'user' | 'assistant';
		text: string;
		tools: ToolNote[];
		drafts: Draft[];
		streaming: boolean;
	}
	interface ThreadInfo {
		id: string;
		title: string;
		updated_at: string;
		messageCount: number;
	}

	let { model = 'model' }: { model?: string } = $props();

	let threads = $state<ThreadInfo[]>([]);
	let activeId = $state<string | null>(null);
	let messages = $state<Msg[]>([]);
	let input = $state('');
	let sending = $state(false);
	let error = $state<string | null>(null);
	let statusNote = $state<string | null>(null);
	let usage = $state<{ prompt_tokens: number; completion_tokens: number } | null>(null);
	let showThreads = $state(false);
	let scroller: HTMLElement | undefined = $state();

	const starters = [
		'Plan my next week from what I have actually logged.',
		'Which muscles am I neglecting, and what should I add?',
		'Do I need a deload? Show me the evidence.',
		'My squat has stalled — diagnose it from the last 8 sessions.',
		'Rebalance my weekly sets across push, pull and legs.'
	];

	let contentLen = $derived(
		messages.reduce((n, m) => n + m.text.length + m.tools.length, 0)
	);

	$effect(() => {
		void contentLen;
		if (scroller) scroller.scrollTop = scroller.scrollHeight;
	});

	async function loadThreads() {
		try {
			const res = await fetch('/api/coach');
			if (!res.ok) return;
			const body = await res.json();
			threads = body.threads ?? [];
		} catch {
			/* non-fatal */
		}
	}

	$effect(() => {
		void loadThreads();
	});

	// Deep links from other pages arrive as ?prompt=… and prefill the composer.
	$effect(() => {
		const preset = page.url.searchParams.get('prompt');
		if (preset && !input) input = preset;
	});

	async function openThread(id: string) {
		try {
			const res = await fetch(`/api/coach/${id}`);
			if (!res.ok) {
				error = 'Could not load that conversation.';
				return;
			}
			const body = await res.json();
			activeId = id;
			messages = (body.messages ?? [])
				.filter((m: { role: string; content: string | null }) => m.content && m.role !== 'tool')
				.map((m: { role: 'user' | 'assistant'; content: string }) => ({
					role: m.role,
					text: m.content,
					tools: [],
					drafts: [],
					streaming: false
				}));
			error = null;
			showThreads = false;
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
	}

	function newThread() {
		activeId = null;
		messages = [];
		error = null;
		usage = null;
		statusNote = null;
	}

	async function removeThread(id: string) {
		await fetch(`/api/coach/${id}`, { method: 'DELETE' });
		if (activeId === id) newThread();
		await loadThreads();
	}

	async function send(preset?: string) {
		const text = (preset ?? input).trim();
		if (!text || sending) return;
		input = '';
		error = null;
		usage = null;
		statusNote = null;

		messages.push({ role: 'user', text, tools: [], drafts: [], streaming: false });
		messages.push({ role: 'assistant', text: '', tools: [], drafts: [], streaming: true });
		const current = messages[messages.length - 1];
		sending = true;

		try {
			const res = await fetch('/api/coach', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ threadId: activeId, message: text })
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				error = body.error ?? `Coach request failed (${res.status})`;
				messages.pop();
				return;
			}
			if (!res.body) {
				error = 'No response stream.';
				messages.pop();
				return;
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';
				for (const line of lines) {
					if (!line.trim()) continue;
					let ev: Record<string, unknown>;
					try {
						ev = JSON.parse(line) as Record<string, unknown>;
					} catch {
						continue;
					}
					if (ev.type === 'delta') current.text += ev.text as string;
					else if (ev.type === 'tool')
						current.tools.push({ name: ev.name as string, summary: ev.summary as string });
					else if (ev.type === 'draft') current.drafts.push(ev.draft as Draft);
					else if (ev.type === 'usage')
						usage = { prompt_tokens: ev.prompt_tokens as number, completion_tokens: ev.completion_tokens as number };
					else if (ev.type === 'status') statusNote = ev.text as string;
					else if (ev.type === 'error') error = ev.message as string;
					else if (ev.type === 'done') activeId = ev.threadId as string;
				}
			}
			reader.releaseLock();
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			current.streaming = false;
			sending = false;
			void loadThreads();
		}
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			void send();
		}
	}
</script>

<div class="grid gap-4 lg:grid-cols-[1fr_260px]">
	<section class="flex min-h-[70vh] flex-col rounded-lg border border-line bg-ink-2">
		<div class="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
			<div class="flex items-center gap-2">
				<button
					onclick={() => (showThreads = !showThreads)}
					class="rounded border border-line px-2 py-1 text-[11px] text-fg-dim hover:text-fg lg:hidden"
				>
					Threads
				</button>
				<span class="text-[12px] text-fg-dim">
					{activeId ? 'Conversation' : 'New conversation'} · <span class="font-mono text-[11px]">{model}</span>
				</span>
			</div>
			<button
				onclick={newThread}
				class="rounded border border-line px-2 py-1 text-[11px] text-fg-dim transition-colors hover:border-accent hover:text-accent"
			>
				+ New
			</button>
		</div>

		{#if statusNote}<div class="border-b border-warn/25 bg-warn/10 px-3 py-1.5 text-[11px] text-warn">{statusNote}</div>{/if}

		<div bind:this={scroller} class="flex-1 space-y-4 overflow-y-auto px-3 py-3">
			{#if messages.length === 0}
				<div class="space-y-3">
					<h2 class="text-[15px] font-semibold tracking-tight">Coach</h2>
					<p class="text-[12.5px] leading-relaxed text-fg-dim">
						Everything here is grounded in your logged Hevy sessions: weekly sets per muscle, top sets,
						estimated 1RM, RPE and rest gaps. Ask for a program and it gets saved as a draft you can
						push to Hevy.
					</p>
					<div class="flex flex-wrap gap-1.5">
						{#each starters as s}
							<button
								onclick={() => send(s)}
								class="rounded-full border border-line bg-ink px-2.5 py-1.5 text-[11.5px] text-fg-dim transition-colors hover:border-accent hover:text-accent"
							>
								{s}
							</button>
						{/each}
					</div>
				</div>
			{/if}

			{#each messages as msg, i (i)}
				<div class={msg.role === 'user' ? 'flex justify-end' : ''}>
					<div
						class="max-w-full rounded-lg px-3 py-2.5 {msg.role === 'user'
							? 'bg-ink-3 max-w-[85%]'
							: 'bg-ink border border-line'}"
					>
						{#if msg.tools.length}
							<div class="mb-2 flex flex-wrap gap-1.5 border-b border-line pb-2">
								{#each msg.tools as t, j (j)}
									<span class="rounded border border-line-2 bg-ink-3 px-1.5 py-0.5 font-mono text-[10px] text-fg-faint" title={t.name}>
										{t.name} · {t.summary}
									</span>
								{/each}
							</div>
						{/if}

						<div class="prose-coach text-[13px] text-fg">
							{@html renderMarkdown(msg.text)}
							{#if msg.streaming && !msg.text}
								<span class="text-fg-faint">thinking…</span>
							{:else if msg.streaming}
								<span class="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-accent align-middle"></span>
							{/if}
						</div>

						{#if msg.drafts.length}
							<div class="mt-3 space-y-3">
								{#each msg.drafts as d (d.id)}
									<DraftCard draft={d} />
								{/each}
							</div>
						{/if}
					</div>
				</div>
			{/each}

			{#if error}<div class="rounded border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad">{error}</div>{/if}
		</div>

		{#if usage}
			<div class="border-t border-line px-3 py-1.5 text-[10px] text-fg-faint tabular">
				{usage.prompt_tokens} prompt · {usage.completion_tokens} completion tokens
			</div>
		{/if}

		<div class="border-t border-line p-2.5">
			<textarea
				bind:value={input}
				onkeydown={onKeydown}
				rows="3"
				placeholder="Ask about your training… (Enter to send, Shift+Enter for a newline)"
				class="w-full resize-none rounded-md border border-line bg-ink px-3 py-2 text-[13px] text-fg outline-none placeholder:text-fg-faint focus:border-line-2"
			></textarea>
			<div class="mt-2 flex items-center justify-between gap-2">
				<span class="text-[10px] text-fg-faint">Reads your mirror; writes only as a draft.</span>
				<button
					onclick={() => send()}
					disabled={sending || !input.trim()}
					class="rounded-md bg-accent px-3.5 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim disabled:cursor-not-allowed disabled:opacity-40"
				>
					{sending ? 'Thinking…' : 'Send'}
				</button>
			</div>
		</div>
	</section>

	<aside class="{showThreads ? 'block' : 'hidden'} lg:block">
		<h3 class="mb-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-fg-faint">Threads</h3>
		<div class="space-y-1">
			{#each threads as t (t.id)}
				<div
					class="group flex items-center gap-1 rounded-md px-2 py-1.5 {t.id === activeId ? 'bg-ink-3' : 'hover:bg-ink-2'}"
				>
					<button
						onclick={() => openThread(t.id)}
						class="flex-1 truncate text-left text-[12px] text-fg-dim hover:text-fg"
					>
						{t.title}
					</button>
					<button
						onclick={() => removeThread(t.id)}
						class="shrink-0 text-[11px] text-fg-faint opacity-0 transition-opacity hover:text-bad group-hover:opacity-100"
						title="Delete thread"
					>
						✕
					</button>
				</div>
			{:else}
				<p class="text-[12px] text-fg-faint">No conversations yet.</p>
			{/each}
		</div>
	</aside>
</div>
