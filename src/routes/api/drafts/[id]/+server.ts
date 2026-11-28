// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { discardDraft, getDraft } from '#lib/server/drafts.js';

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

export function DELETE({ params }: { params: { id: string } }) {
	try {
		const removed = discardDraft(params.id);
		if (!removed)
			return json(
				{ error: 'Draft not found, or it was already pushed to Hevy.', code: 'not_found' },
				{ status: 409 }
			);
		return json({ ok: true });
	} catch (err) {
		return errorResponse(err);
	}
}
