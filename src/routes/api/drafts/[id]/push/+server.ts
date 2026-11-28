// [AI ASSISTED CODE]
// The ONLY write path to Hevy. Deliberately human-triggered from the Routines UI,
// never callable by the model.
import { errorResponse, json } from '#lib/server/http.js';
import { pushDraftToHevy } from '#lib/server/drafts.js';

export const prerender = false;

export async function POST({ params }: { params: { id: string } }) {
	try {
		const result = await pushDraftToHevy(params.id);
		return json({ ok: true, ...result });
	} catch (err) {
		return errorResponse(err);
	}
}
