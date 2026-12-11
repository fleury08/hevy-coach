// [AI ASSISTED CODE]
// Read a draft, hide/show it, or delete the local record for good. Discarding is
// `POST /api/drafts/[id]/discard` — it keeps the draft in the history list.
import { badRequest, errorResponse, json, readJson } from '#lib/server/http.js';
import { deleteDraft, getDraft, setDraftHidden } from '#lib/server/drafts.js';

export const prerender = false;

export function GET({ params }: { params: { id: string } }) {
	try {
		const draft = getDraft(params.id);
		if (!draft) return json({ error: 'Draft not found.', code: 'not_found' }, { status: 404 });
		return json(draft);
	} catch (err) {
		return errorResponse(err);
	}
}

// [AI - BEGIN]
export async function PATCH({ params, request }: { params: { id: string }; request: Request }) {
	try {
		const body = await readJson<{ hidden?: boolean }>(request);
		if (typeof body?.hidden !== 'boolean') return badRequest('hidden must be true or false');

		const draft = setDraftHidden(params.id, body.hidden);
		if (!draft) return json({ error: 'Draft not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true, draft });
	} catch (err) {
		return errorResponse(err);
	}
}

/** Permanent removal of the local draft. Routines already pushed to Hevy stay there. */
export function DELETE({ params }: { params: { id: string } }) {
	try {
		const removed = deleteDraft(params.id);
		if (!removed) return json({ error: 'Draft not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
}
// [AI - END]
