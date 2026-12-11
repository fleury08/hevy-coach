// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { deleteThread, getThread } from '#lib/server/coach.js';

export const prerender = false;

export function GET({ params }: { params: { threadId: string } }) {
	try {
		const thread = getThread(params.threadId);
		if (!thread) return json({ error: 'Thread not found.', code: 'not_found' }, { status: 404 });
		return json(thread);
	} catch (err) {
		return errorResponse(err);
	}
}

export function DELETE({ params }: { params: { threadId: string } }) {
	try {
		// [AI - BEGIN] An unknown id is a 404, not a silent success.
		if (!deleteThread(params.threadId))
			return json({ error: 'Thread not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true });
		// [AI - END]
	} catch (err) {
		return errorResponse(err);
	}
}
