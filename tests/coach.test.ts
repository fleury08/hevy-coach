// [AI ASSISTED CODE]
// Coach thread/message persistence: editing, deleting and re-running a turn.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, deleteSetting, getDb, setSetting } from '../src/lib/server/db.js';
import {
	deleteFromMessage,
	editMessage,
	getMessage,
	getThread,
	listThreads,
	runCoach,
	systemPrompt,
	SYSTEM_PROMPT_BASE,
	truncateAfter
} from '../src/lib/server/coach.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/coachtest-'), 'test.db');
	process.env.LLM_BASE_URL = 'http://llm.test/v1';
	process.env.LLM_API_KEY = 'test-key';
	process.env.LLM_MODEL = 'test-model';
	getDb();
});

afterAll(() => closeDb());
afterEach(() => vi.unstubAllGlobals());

/** A chat completion that answers in prose only — no tool calls. */
function stubAnswer(text: string) {
	vi.stubGlobal('fetch', async () => {
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				const enc = new TextEncoder();
				controller.enqueue(
					enc.encode(`data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}\n\n`)
				);
				controller.enqueue(enc.encode('data: [DONE]\n\n'));
				controller.close();
			}
		});
		return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
	});
}

async function ask(threadId: string | null, message: string, regenerateFrom?: number): Promise<string> {
	let done: string | null = null;
	for await (const ev of runCoach({ threadId, message, regenerateFrom })) {
		if (ev.type === 'done') done = ev.threadId;
	}
	if (!done) throw new Error('coach produced no done event');
	return done;
}

function transcript(threadId: string) {
	const thread = getThread(threadId);
	if (!thread) throw new Error('thread missing');
	return thread.messages;
}

describe('coach transcript', () => {
	it('stores the user prompt and the answer', async () => {
		stubAnswer('Train legs twice a week.');
		const threadId = await ask(null, 'How often should I train legs?');

		const rows = transcript(threadId);
		expect(rows.map((m) => m.role)).toEqual(['user', 'assistant']);
		expect(rows[1].content).toBe('Train legs twice a week.');
		expect(listThreads().some((t) => t.id === threadId)).toBe(true);
	});

	it('renames the thread when the first prompt is edited', async () => {
		stubAnswer('Okay.');
		const threadId = await ask(null, 'Original question that is quite long');

		const userId = transcript(threadId)[0].id;
		const edited = editMessage(threadId, userId, 'Shorter question');
		expect(edited?.content).toBe('Shorter question');
		expect(getThread(threadId)?.thread.title).toBe('Shorter question');
	});

	it('re-runs a prompt without appending a duplicate', async () => {
		stubAnswer('First answer.');
		const threadId = await ask(null, 'Should I deload?');
		const userId = transcript(threadId)[0].id;

		stubAnswer('Second answer.');
		await ask(threadId, 'Should I deload this week?', userId);

		const rows = transcript(threadId);
		expect(rows.map((m) => m.role)).toEqual(['user', 'assistant']);
		expect(rows[0].content).toBe('Should I deload this week?');
		expect(rows[1].content).toBe('Second answer.');
	});

	it('keeps the message and drops what follows when truncating', async () => {
		stubAnswer('A1');
		const threadId = await ask(null, 'Q1');
		stubAnswer('A2');
		await ask(threadId, 'Q2');

		const userId = transcript(threadId)[0].id;
		expect(truncateAfter(threadId, userId)).toBe(3);
		expect(transcript(threadId).map((m) => m.content)).toEqual(['Q1']);
	});

	it('deletes a message together with everything after it', async () => {
		stubAnswer('A1');
		const threadId = await ask(null, 'Q1');
		stubAnswer('A2');
		await ask(threadId, 'Q2');

		const firstAnswer = transcript(threadId)[1].id;
		expect(deleteFromMessage(threadId, firstAnswer)).toBe(3);
		expect(transcript(threadId).map((m) => m.content)).toEqual(['Q1']);
	});

	it('refuses to touch a message that belongs to another thread', async () => {
		stubAnswer('A1');
		const mine = await ask(null, 'Q1');
		stubAnswer('A2');
		const theirs = await ask(null, 'Q2');

		const foreignId = transcript(theirs)[0].id;
		expect(getMessage(mine, foreignId)).toBeNull();
		expect(editMessage(mine, foreignId, 'nope')).toBeNull();
		expect(deleteFromMessage(mine, foreignId)).toBe(0);
		expect(transcript(mine).map((m) => m.content)).toEqual(['Q1', 'A1']);
	});

	it('swaps the built-in prompt for a custom one saved in settings', () => {
		expect(systemPrompt().startsWith(SYSTEM_PROMPT_BASE)).toBe(true);

		setSetting('coach_prompt', 'You are a mobility-focused coach.');
		try {
			expect(systemPrompt().startsWith('You are a mobility-focused coach.')).toBe(true);
		} finally {
			deleteSetting('coach_prompt');
		}
		// The training memory pack is appended either way.
		expect(systemPrompt()).toContain('# TRAINING MEMORY');
	});
});
