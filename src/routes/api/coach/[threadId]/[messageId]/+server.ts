// [AI ASSISTED CODE]
// Per-message chat actions: rewrite one message, or delete it together with everything after it.
// Re-running a turn is not here — it streams through POST /api/coach with `regenerateFrom`.
import { badRequest, errorResponse, json, readJson } from '#lib/server/http.js';
import { deleteFromMessage, editMessage, getMessage } from '#lib/server/coach.js';

export const prerender = false;

const MAX_CHARS = 4000;

function idOrError(messageId: string): number | Response {
	const id = Number(messageId);
	return Number.isInteger(id) ? id : badRequest('message id must be a number');
}

export function GET({ params }: { params: { threadId: string; messageId: string } }) {
	try {
		const id = idOrError(params.messageId);
		if (id instanceof Response) return id;
		const message = getMessage(params.threadId, id);
		if (!message) return json({ error: 'Message not found.', code: 'not_found' }, { status: 404 });
		return json({ message });
	} catch (err) {
		return errorResponse(err);
	}
}

export async function PATCH({
	params,
	request
}: {
	params: { threadId: string; messageId: string };
	request: Request;
}) {
	try {
		const id = idOrError(params.messageId);
		if (id instanceof Response) return id;
		const body = await readJson<{ content?: string }>(request);
		const content = body?.content?.trim();
		if (!content) return badRequest('content is required');
		if (content.length > MAX_CHARS) return badRequest(`content is too long (max ${MAX_CHARS} chars)`);

		const message = editMessage(params.threadId, id, content);
		if (!message) return json({ error: 'Message not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true, message });
	} catch (err) {
		return errorResponse(err);
	}
}

export function DELETE({ params }: { params: { threadId: string; messageId: string } }) {
	try {
		const id = idOrError(params.messageId);
		if (id instanceof Response) return id;
		const removed = deleteFromMessage(params.threadId, id);
		if (!removed) return json({ error: 'Message not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true, removed });
	} catch (err) {
		return errorResponse(err);
	}
}
