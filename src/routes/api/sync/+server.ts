// [AI ASSISTED CODE]
import { errorResponse, json, readJson, badRequest } from '#lib/server/http.js';
import { runSync, syncProgress } from '#lib/server/sync.js';

export const prerender = false;

export function GET() {
	return json(syncProgress());
}

/**
 * Starts a sync in the background and returns immediately.
 * The client polls GET for progress, so a 15k-exercise full sync can't time out the request.
 */
export async function POST({ request }: { request: Request }) {
	const body = await readJson<{ mode?: string }>(request);
	const mode = body?.mode === 'incremental' ? 'incremental' : 'full';
	if (body?.mode !== undefined && body.mode !== 'full' && body.mode !== 'incremental')
		return badRequest("mode must be 'full' or 'incremental'");

	if (syncProgress().running) return json({ error: 'A sync is already running.', code: 'busy' }, { status: 409 });

	void runSync(mode).catch(() => {
		// runSync records the error in sync_progress; nothing else to do here.
	});

	return json({ started: true, mode }, { status: 202 });
}
