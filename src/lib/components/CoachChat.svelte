<!-- [AI ASSISTED CODE] Streaming coach conversation with tool activity, inline routine drafts and per-message edit / resend / delete. -->
<script lang="ts">
	import DraftCard, { type Draft } from './DraftCard.svelte';
	import { renderMarkdown } from '#lib/markdown.js';
	import { page } from '$app/state';

	interface ToolNote {
		name: string;
		summary: string;
	}
	interface Msg {
		/** SQLite row id once the turn is persisted; null while it only exists in the browser. */
		id: number | null;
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
	interface StoredMessage {
		id: number;
		/** The mirror also stores `tool` rows; they are filtered out before rendering. */
		role: 'user' | 'assistant' | 'tool';
		content: string | null;
	}

	type UserOrAssistant = StoredMessage & { role: 'user' | 'assistant' };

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
	/** Index of the message being rewritten, plus the text in the editor. */
	let editingIndex = $state<number | null>(null);
	let draftText = $state('');

	const starters = [
		'Plan my next week from what I have actually logged.',
		'Which muscles am I neglecting, and what should I add?',
		'Do I need a deload? Show me the evidence.',
		'My squat has stalled — diagnose it from the last 8 sessions.',
		'Rebalance my weekly sets across push, pull and legs.'
	];

	const actionBtn =
		'rounded px-1.5 py-0.5 text-[11px] text-fg-faint transition-colors hover:text-fg disabled:cursor-not-allowed disabled:opacity-30';
	const editorBtn =
		'rounded border border-line px-2 py-1 text-[11px] text-fg-dim transition-colors hover:border-accent hover:text-accent';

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

	function toMsg(m: UserOrAssistant): Msg {
		return { id: m.id, role: m.role, text: m.content ?? '', tools: [], drafts: [], streaming: false };
	}

	function visible(stored: StoredMessage[]): UserOrAssistant[] {
		return stored.filter(
			(m): m is UserOrAssistant => Boolean(m.content) && m.role !== 'tool'
		);
	}

	async function openThread(id: string) {
		try {
			const res = await fetch(`/api/coach/${id}`);
			if (!res.ok) {
				error = 'Could not load that conversation.';
				return;
			}
			const body = await res.json();
			activeId = id;
			editingIndex = null;
			messages = visible(body.messages ?? []).map(toMsg);
			error = null;
			showThreads = false;
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
	}

	function newThread() {
		activeId = null;
		messages = [];
		editingIndex = null;
		error = null;
		usage = null;
		statusNote = null;
	}

	async function removeThread(id: string) {
		await fetch(`/api/coach/${id}`, { method: 'DELETE' });
		if (activeId === id) newThread();
		await loadThreads();
	}

	/**
	 * Puts row ids onto the transcript. Local messages and stored messages are in the same order,
	 * so ids can be matched by position; anything else (tools, drafts) stays as streamed.
	 */
	async function syncIds() {
		if (!activeId) return;
		try {
			const res = await fetch(`/api/coach/${activeId}`);
			if (!res.ok) return;
			const body = await res.json();
			const stored = visible(body.messages ?? []);
			if (stored.length !== messages.length) return;
			messages = messages.map((m, i) => ({ ...m, id: stored[i].id }));
		} catch {
			/* non-fatal */
		}
	}

	/** Runs one coach turn against the NDJSON stream and fills the placeholder message. */
	async function streamTurn(
		payload: { threadId: string | null; message: string; regenerateFrom?: number },
		current: Msg
	) {
		try {
			const res = await fetch('/api/coach', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(payload)
			});

			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				error = body.error ?? `Coach request failed (${res.status})`;
				messages.pop(); // the placeholder is always the last message while `sending` is true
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
						usage = {
							prompt_tokens: ev.prompt_tokens as number,
							completion_tokens: ev.completion_tokens as number
						};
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
			void syncIds();
		}
	}

	async function send(preset?: string) {
		const text = (preset ?? input).trim();
		if (!text || sending) return;
		input = '';
		error = null;
		usage = null;
		statusNote = null;
		editingIndex = null;

		messages.push({ id: null, role: 'user', text, tools: [], drafts: [], streaming: false });
		const placeholder: Msg = { id: null, role: 'assistant', text: '', tools: [], drafts: [], streaming: true };
		messages.push(placeholder);
		const current = messages[messages.length - 1];
		sending = true;

		await streamTurn({ threadId: activeId, message: text }, current);
	}

	function startEdit(index: number) {
		if (sending) return;
		editingIndex = index;
		draftText = messages[index].text;
	}

	function cancelEdit() {
		editingIndex = null;
		draftText = '';
	}

	async function saveEdit(index: number, rerun = false) {
		const msg = messages[index];
		const text = draftText.trim();
		if (!msg || !text) return;

		if (msg.id !== null && activeId) {
			const res = await fetch(`/api/coach/${activeId}/${msg.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ content: text })
			});
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				error = body.error ?? `Could not save the message (${res.status})`;
				return;
			}
		}
		msg.text = text;
		editingIndex = null;
		draftText = '';
		if (rerun && msg.role === 'user') await regenerateFrom(index);
	}

	/** Drops the answer that follows this user message and asks the coach again. */
	async function regenerateFrom(index: number) {
		const msg = messages[index];
		if (!msg || msg.role !== 'user' || sending) return;
		if (msg.id === null || !activeId) {
			error = 'That message is not saved yet — send a message first.';
			return;
		}

		editingIndex = null;
		error = null;
		usage = null;
		statusNote = null;
		messages = messages.slice(0, index + 1);
		const placeholder: Msg = {
			id: null,
			role: 'assistant',
			text: '',
			tools: [],
			drafts: [],
			streaming: true
		};
		messages.push(placeholder);
		const current = messages[messages.length - 1];
		sending = true;

		await streamTurn(
			{ threadId: activeId, message: msg.text, regenerateFrom: msg.id },
			current
		);
	}

	/** Re-runs the prompt that produced this answer. */
	function regenerateAnswer(index: number) {
		for (let i = index - 1; i >= 0; i -= 1) {
			if (messages[i].role === 'user') return regenerateFrom(i);
		}
		error = 'No prompt before that answer to re-run.';
	}

	/** Removes the message and everything after it, server-side too. */
	async function removeMessage(index: number) {
		const msg = messages[index];
		if (!msg || sending) return;
		if (msg.id !== null && activeId) {
			const res = await fetch(`/api/coach/${activeId}/${msg.id}`, { method: 'DELETE' });
			if (!res.ok) {
				const body = await res.json().catch(() => ({}));
				error = body.error ?? `Could not delete the message (${res.status})`;
				return;
			}
		}
		messages = messages.slice(0, index);
		editingIndex = null;
		await loadThreads();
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
					<p class="text-[11px] text-fg-faint">
						Hover a message to edit it, resend it, or delete everything after it.
					</p>
				</div>
			{/if}

			{#each messages as msg, i (i)}
				<div class={msg.role === 'user' ? 'flex justify-end' : ''}>
					<div class="group {msg.role === 'user' ? 'max-w-[85%]' : 'w-full'}">
						{#if editingIndex === i}
							<div class="rounded-lg border border-accent/40 bg-ink-3 px-3 py-2.5">
								<textarea
									bind:value={draftText}
									rows="4"
									class="w-full resize-none rounded-md border border-line bg-ink px-2.5 py-2 text-[13px] text-fg outline-none focus:border-line-2"
								></textarea>
								<div class="mt-2 flex flex-wrap items-center gap-1.5">
									<button onclick={() => saveEdit(i)} class={editorBtn}>Save</button>
									{#if msg.role === 'user'}
										<button onclick={() => saveEdit(i, true)} class={editorBtn}>Save &amp; resend</button>
									{/if}
									<button onclick={cancelEdit} class={editorBtn}>Cancel</button>
									<span class="text-[10px] text-fg-faint">
										{msg.role === 'user'
											? 'Resending drops this answer and everything after it.'
											: 'Edits the record only — nothing is re-asked.'}
									</span>
								</div>
							</div>
						{:else}
							<div
								class="rounded-lg px-3 py-2.5 {msg.role === 'user' ? 'bg-ink-3' : 'bg-ink border border-line'}"
							>
								{#if msg.tools.length}
									<div class="mb-2 flex flex-wrap gap-1.5 border-b border-line pb-2">
										{#each msg.tools as t, j (j)}
											<span
												class="rounded border border-line-2 bg-ink-3 px-1.5 py-0.5 font-mono text-[10px] text-fg-faint"
												title={t.name}
											>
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

							<div
								class="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 {msg.role ===
								'user'
									? 'justify-end'
									: ''} {msg.streaming || sending ? 'pointer-events-none opacity-0' : ''}"
							>
								<button onclick={() => startEdit(i)} class={actionBtn} title="Edit this message">✎ Edit</button>
								{#if msg.role === 'user'}
									<button
										onclick={() => regenerateFrom(i)}
										class={actionBtn}
										title="Drop this answer and ask again"
									>
										↻ Resend
									</button>
								{:else}
									<button
										onclick={() => regenerateAnswer(i)}
										class={actionBtn}
										title="Re-run the prompt that produced this answer"
									>
										↻ Regenerate
									</button>
								{/if}
								<button
									onclick={() => removeMessage(i)}
									class={actionBtn}
									title="Delete this message and everything after it"
								>
									✕ Delete
								</button>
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
