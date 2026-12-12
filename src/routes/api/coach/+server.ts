// [AI ASSISTED CODE]
// Streams the coach turn as NDJSON: one JSON object per line, flushed as it happens.
import { json, readJson, badRequest } from '#lib/server/http.js';
import { listThreads, runCoach } from '#lib/server/coach.js';
import { llmConfig } from '#lib/server/config.js';
import { syncProgress } from '#lib/server/sync.js';

export const prerender = false;

export function GET() {
	return json({ threads: listThreads(30), model: llmConfig().model });
}

interface CoachRequest {
	threadId?: string | null;
	message?: string;
	/** User message id to re-run; drops that message's answer and everything after it. */
	regenerateFrom?: number | null;
}

export async function POST({ request }: { request: Request }) {
	const body = await readJson<CoachRequest>(request);
	if (!body?.message?.trim()) return badRequest('message is required');
	if (body.regenerateFrom !== null && body.regenerateFrom !== undefined && !Number.isInteger(body.regenerateFrom))
		return badRequest('regenerateFrom must be a message id');
	const message = body.message.trim();
	if (message.length > 4000) return badRequest('message is too long (max 4000 chars)');

	const coachCfg = llmConfig();
	if (!coachCfg.apiKey)
		return json(
			{ error: 'No LLM API key configured. Add it in Settings.', code: 'no_llm_key' },
			{ status: 400 }
		);

	// A stale mirror makes the coach confidently wrong, so say so up front.
	const sync = syncProgress();

	const encoder = new TextEncoder();
	const abort = new AbortController();
	request.signal.addEventListener('abort', () => abort.abort());

	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			const send = (payload: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
			try {
				// [AI - BEGIN] `startedAt` is when the (possibly still running) sync began;
				// "last sync" means when the last completed one finished.
				send({
					type: 'context',
					model: coachCfg.model,
					syncRunning: sync.running,
					lastSync: sync.lastReport?.finishedAt ?? null
				});
				// [AI - END]
				for await (const event of runCoach({
					threadId: body.threadId ?? null,
					message,
					regenerateFrom: body.regenerateFrom ?? null,
					signal: abort.signal
				})) {
					send(event);
				}
			} catch (err) {
				send({ type: 'error', message: err instanceof Error ? err.message : String(err) });
			} finally {
				controller.close();
			}
		}
	});

	return new Response(stream, {
		headers: {
			'content-type': 'application/x-ndjson; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			'x-accel-buffering': 'no'
		}
	});
}
