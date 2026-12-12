// [AI ASSISTED CODE]
// Minimal OpenAI-compatible Chat Completions client with SSE streaming and tool calls.
// Hand-rolled (no AI SDK) so any compatible endpoint works: OpenAI, OpenRouter,
// Ollama, LM Studio, or a private gateway.
import type { LlmConfig } from './config.js';

export type Role = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
	id: string;
	type: 'function';
	function: { name: string; arguments: string };
}

export interface ChatMessage {
	role: Role;
	content: string | null;
	tool_calls?: ToolCall[];
	tool_call_id?: string;
	name?: string;
}

export interface ToolSpec {
	name: string;
	description: string;
	/** JSON Schema for the arguments. */
	parameters: Record<string, unknown>;
}

export type StreamEvent =
	| { type: 'delta'; text: string }
	| { type: 'tool_call'; id: string; name: string; args: unknown }
	| { type: 'usage'; prompt_tokens: number; completion_tokens: number }
	| { type: 'retry_without_tools' };

interface RawDelta {
	content?: string | null;
	tool_calls?: Array<{
		index: number;
		id?: string;
		function?: { name?: string; arguments?: string };
	}>;
}

interface RawChunk {
	choices?: Array<{ delta?: RawDelta; finish_reason?: string | null }>;
	usage?: { prompt_tokens?: number; completion_tokens?: number };
	error?: { message?: string };
}

/**
 * OpenAI's tool envelope. A bare `{ name, description, parameters }` object is rejected by
 * stricter parsers — e.g. text-generation-webui replies `500 Failed to parse tools: Missing
 * tool type` — so every endpoint gets the `{ type: 'function', function: {...} }` shape.
 */
export function toOpenAiTools(specs: ToolSpec[]): Array<{ type: 'function'; function: ToolSpec }> {
	return specs.map((spec) => ({ type: 'function' as const, function: spec }));
}

/** Tool rejection worth retrying without tools: 4xx, or a 5xx that says it could not parse tools. */
function isToolError(status: number, body: string): boolean {
	if (status >= 400 && status < 500 && /tool/i.test(body)) return true;
	if (status >= 500 && /parse tools|tool type|tool_choice/i.test(body)) return true;
	return false;
}

export interface StreamOptions {
	temperature?: number;
	maxTokens?: number;
	signal?: AbortSignal;
	/** Drop tools when the endpoint rejects them (some local models can't do function calls). */
	allowToolFallback?: boolean;
}

/**
 * Streams a chat completion. Yields text deltas and completed tool calls.
 * Tool calls are only emitted once their argument JSON is complete.
 */
export async function* streamChat(
	cfg: LlmConfig,
	messages: ChatMessage[],
	tools: ToolSpec[] | undefined,
	opts: StreamOptions = {}
): AsyncGenerator<StreamEvent> {
	if (!cfg.apiKey) throw new Error('No LLM API key configured. Set it in Settings.');

	let activeTools = tools;
	let url = `${cfg.baseUrl}/chat/completions`;

	const buildBody = () => ({
		model: cfg.model,
		messages,
		stream: true,
		...(activeTools && activeTools.length ? { tools: toOpenAiTools(activeTools), tool_choice: 'auto' } : {}),
		...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
		...(opts.maxTokens !== undefined ? { max_tokens: opts.maxTokens } : {})
	});

	let res: Response;
	try {
		res = await post(url, cfg, buildBody(), opts.signal);
	} catch (err) {
		throw new Error(`LLM request failed: ${err instanceof Error ? err.message : String(err)}`);
	}

	if (!res.ok) {
		const body = await res.text().catch(() => '');
		if (activeTools && opts.allowToolFallback && isToolError(res.status, body)) {
			// Endpoint can't do function calling — continue without tools so the coach
			// can still answer from the memory pack baked into the system prompt.
			yield { type: 'retry_without_tools' };
			activeTools = undefined;
			res = await post(url, cfg, buildBody(), opts.signal);
			if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 400)}`);
		} else {
			throw new Error(`LLM ${res.status}: ${body.slice(0, 400)}`);
		}
	}

	if (!res.body) throw new Error('LLM returned an empty stream.');

	const decoder = new TextDecoder();
	const reader = res.body.getReader();
	let buffer = '';
	// Accumulate tool-call fragments per index until arguments parse.
	const partial = new Map<number, { id: string; name: string; args: string }>();
	let usage: { prompt_tokens: number; completion_tokens: number } | null = null;
	let emittedToolCall = false;

	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });

			// SSE frames are separated by a blank line; keep the trailing partial frame.
			const frames = buffer.split('\n\n');
			buffer = frames.pop() ?? '';

			for (const frame of frames) {
				for (const rawLine of frame.split('\n')) {
					const line = rawLine.trim();
					if (!line.startsWith('data:')) continue;
					const payload = line.slice(5).trim();
					if (payload === '[DONE]') continue;
					let chunk: RawChunk;
					try {
						chunk = JSON.parse(payload) as RawChunk;
					} catch {
						continue; // keep-alive or partial JSON from a flaky proxy
					}
					if (chunk.error?.message) throw new Error(`LLM stream error: ${chunk.error.message}`);
					if (chunk.usage) {
						usage = {
							prompt_tokens: chunk.usage.prompt_tokens ?? 0,
							completion_tokens: chunk.usage.completion_tokens ?? 0
						};
					}
					const delta = chunk.choices?.[0]?.delta;
					if (!delta) continue;
					if (typeof delta.content === 'string' && delta.content.length) {
						yield { type: 'delta', text: delta.content };
					}
					for (const tc of delta.tool_calls ?? []) {
						const entry = partial.get(tc.index) ?? { id: '', name: '', args: '' };
						if (tc.id) entry.id = tc.id;
						if (tc.function?.name) entry.name += tc.function.name;
						if (tc.function?.arguments) entry.args += tc.function.arguments;
						partial.set(tc.index, entry);
					}
				}
			}
		}

		// Flush whatever the decoder still holds.
		buffer += decoder.decode();
		for (const frame of buffer.split('\n\n')) {
			for (const rawLine of frame.split('\n')) {
				const line = rawLine.trim();
				if (!line.startsWith('data:')) continue;
				const payload = line.slice(5).trim();
				if (payload === '[DONE]') continue;
				try {
					const chunk = JSON.parse(payload) as RawChunk;
					const delta = chunk.choices?.[0]?.delta;
					if (typeof delta?.content === 'string' && delta.content) yield { type: 'delta', text: delta.content };
				} catch {
					/* ignore */
				}
			}
		}

		for (const entry of [...partial.entries()].sort((a, b) => a[0] - b[0])) {
			const call = entry[1];
			if (!call.name) continue;
			let args: unknown = {};
			try {
				args = call.args ? JSON.parse(call.args) : {};
			} catch {
				args = {}; // a truncated argument blob becomes an empty object, not a crash
			}
			emittedToolCall = true;
			yield {
				type: 'tool_call',
				id: call.id || `call_${entry[0]}`,
				name: call.name,
				args
			};
		}

		if (usage) yield { type: 'usage', ...usage };
	} finally {
		reader.releaseLock();
	}
}

async function post(
	url: string,
	cfg: LlmConfig,
	body: unknown,
	signal?: AbortSignal
): Promise<Response> {
	return fetch(url, {
		method: 'POST',
		headers: {
			authorization: `Bearer ${cfg.apiKey}`,
			'content-type': 'application/json',
			accept: 'text/event-stream'
		},
		body: JSON.stringify(body),
		signal: signal ?? AbortSignal.timeout(120_000)
	});
}
