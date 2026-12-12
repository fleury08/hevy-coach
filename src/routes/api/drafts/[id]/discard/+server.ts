// [AI ASSISTED CODE]
// Rejects a proposal but keeps it in the history list. Use DELETE on the draft itself to
// erase the local record, or PATCH it to hide it from the lists.
import { errorResponse, json } from '#lib/server/http.js';
import { discardDraft, getDraft } from '#lib/server/drafts.js';

export const prerender = false;

export function POST({ params }: { params: { id: string } }) {
	try {
		const discarded = discardDraft(params.id);
		if (!discarded) {
			const draft = getDraft(params.id);
			if (draft)
				return json(
					{ error: 'That draft is already pushed to Hevy.', code: 'already_pushed' },
					{ status: 409 }
				);
			return json({ error: 'Draft not found.', code: 'not_found' }, { status: 404 });
		}
		return json({ ok: true, draft: getDraft(params.id) });
	} catch (err) {
		return errorResponse(err);
	}
}
