// [AI ASSISTED CODE]
import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamChat, type StreamEvent } from '../src/lib/server/llm.js';

const cfg = { baseUrl: 'https://llm.test/v1', apiKey: 'test-key', model: 'test-model' };

function sse(chunks: string[], status = 200, headers = { 'content-type': 'text/event-stream' }): Response {
	const encoder = new TextEncoder();
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const c of chunks) controller.enqueue(encoder.encode(c));
			controller.close();
		}
	});
	return new Response(status === 200 ? body : undefined, {
		status,
		headers: status === 200 ? headers : { 'content-type': 'text/plain' }
	});
}

async function collect(gen: AsyncGenerator<StreamEvent>): Promise<StreamEvent[]> {
	const events: StreamEvent[] = [];
	for await (const e of gen) events.push(e);
	return events;
}

afterEach(() => vi.unstubAllGlobals());

describe('streamChat', () => {
	it('assembles text deltas in order', async () => {
		vi.stubGlobal('fetch', async () =>
			sse([
				'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
				'data: {"choices":[{"delta":{"content":"lo there"}}]}\n\n',
				'data: [DONE]\n\n'
			])
		);
		const events = await collect(streamChat(cfg, [{ role: 'user', content: 'hi' }], undefined));
		expect(events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text)).toEqual([
			'Hel',
			'lo there'
		]);
	});

	it('reassembles a tool call split across chunks', async () => {
		vi.stubGlobal('fetch', async () =>
			sse([
				'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"search_exercises","arguments":"{\\"qu"}}]}}]}\n\n',
				'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ery\\":\\"bench\\"}"}}]}}]}\n\n',
				'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
				'data: [DONE]\n\n'
			])
		);
		const events = await collect(
			streamChat(cfg, [{ role: 'user', content: 'find bench' }], [
				{ name: 'search_exercises', description: 'x', parameters: { type: 'object' } }
			])
		);
		const call = events.find((e) => e.type === 'tool_call');
		expect(call).toMatchObject({ name: 'search_exercises', args: { query: 'bench' }, id: 'call_1' });
	});

	it('survives frames split across network chunks', async () => {
		const frame = 'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n';
		vi.stubGlobal('fetch', async () => sse([frame.slice(0, 18), frame.slice(18)]));
		const events = await collect(streamChat(cfg, [{ role: 'user', content: 'hi' }], undefined));
		expect(events.some((e) => e.type === 'delta' && e.text === 'partial')).toBe(true);
	});

	it('ignores keep-alive comments and malformed frames', async () => {
		vi.stubGlobal('fetch', async () =>
			sse([': keep-alive\n\n', 'data: not json\n\n', 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n'])
		);
		const events = await collect(streamChat(cfg, [{ role: 'user', content: 'hi' }], undefined));
		expect(events.map((e) => (e as { text?: string }).text).filter(Boolean)).toEqual(['ok']);
	});

	it('reports usage', async () => {
		vi.stubGlobal('fetch', async () =>
			sse([
				'data: {"choices":[{"delta":{"content":"x"}}]}\n\n',
				'data: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":30}}\n\n'
			])
		);
		const events = await collect(streamChat(cfg, [{ role: 'user', content: 'hi' }], undefined));
		expect(events).toContainEqual({ type: 'usage', prompt_tokens: 120, completion_tokens: 30 });
	});

	it('falls back to no tools when the endpoint rejects them', async () => {
		let calls = 0;
		vi.stubGlobal('fetch', async () => {
			calls += 1;
			if (calls === 1)
				return new Response('Inappropriate "tool_choice" for this model', { status: 400 });
			return sse(['data: {"choices":[{"delta":{"content":"answer without tools"}}]}\n\n']);
		});
		const events = await collect(
			streamChat(cfg, [{ role: 'user', content: 'hi' }], [
				{ name: 'x', description: 'x', parameters: { type: 'object' } }
			], { allowToolFallback: true })
		);
		expect(events).toContainEqual({ type: 'retry_without_tools' });
		expect(events.some((e) => e.type === 'delta')).toBe(true);
	});

	it('throws on an unrecoverable status', async () => {
		vi.stubGlobal('fetch', async () => new Response('unauthorized', { status: 401 }));
		await expect(collect(streamChat(cfg, [{ role: 'user', content: 'hi' }], undefined))).rejects.toThrow(/401/);
	});

	it('requires an API key', async () => {
		await expect(
			collect(streamChat({ ...cfg, apiKey: '' }, [{ role: 'user', content: 'hi' }], undefined))
		).rejects.toThrow(/API key/);
	});
});

// [AI ASSISTED CODE]
it('sends tools inside the OpenAI function envelope', async () => {
	const calls: string[] = [];
	vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
		calls.push(init.body);
		return sse(['data: [DONE]\n\n']);
	});

	await collect(
		streamChat(cfg, [{ role: 'user', content: 'hi' }], [
			{
				name: 'get_training_memory',
				description: 'Refresh the pack',
				parameters: { type: 'object', properties: {} }
			}
		])
	);

	expect(JSON.parse(calls[0]).tools).toEqual([
		{
			type: 'function',
			function: {
				name: 'get_training_memory',
				description: 'Refresh the pack',
				parameters: { type: 'object', properties: {} }
			}
		}
	]);
});

// [AI ASSISTED CODE]
it('falls back to no tools on a 500 that complains about tool parsing', async () => {
	const bodies: string[] = [];
	let calls = 0;
	vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
		bodies.push(init.body);
		if (calls++ === 0) {
			return new Response(
				'{"error":{"code":500,"message":"Failed to parse tools: Missing tool type"}}',
				{ status: 500 }
			);
		}
		return sse([
			'data: {"choices":[{"delta":{"content":"Answering without tools."}}]}\n\n',
			'data: [DONE]\n\n'
		]);
	});

	const events = await collect(
		streamChat(cfg, [{ role: 'user', content: 'hi' }], [{ name: 'x', description: 'd', parameters: {} }], {
			allowToolFallback: true
		})
	);

	expect(events[0]).toEqual({ type: 'retry_without_tools' });
	expect(events.some((e) => e.type === 'delta' && e.text === 'Answering without tools.')).toBe(true);
	expect(JSON.parse(bodies[1]).tools).toBeUndefined();
});
