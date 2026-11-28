// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { listDrafts } from '#lib/server/drafts.js';
import { mirroredRoutines } from '#lib/server/routines.js';

export const prerender = false;

export function GET() {
	try {
		return json({ routines: mirroredRoutines(60), drafts: listDrafts(20) });
	} catch (err) {
		return errorResponse(err);
	}
}
