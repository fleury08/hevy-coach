// [AI ASSISTED CODE]
// [AI - BEGIN]
// Hide/show a MIRRORED routine locally. Hevy is never touched: the public API has no
// routine delete, so hiding is purely a local-mirror concern (the row stays in Hevy and
// is only pruned from the mirror when a full sync stops seeing it upstream).
import { badRequest, errorResponse, json, readJson } from '#lib/server/http.js';
import { setRoutineHidden } from '#lib/server/routines.js';

export const prerender = false;

export async function PATCH({ params, request }: { params: { id: string }; request: Request }) {
	try {
		const body = await readJson<{ hidden?: boolean }>(request);
		if (typeof body?.hidden !== 'boolean') return badRequest('hidden must be true or false');

		const routine = setRoutineHidden(params.id, body.hidden);
		if (!routine) return json({ error: 'Routine not found.', code: 'not_found' }, { status: 404 });
		return json({ ok: true, routine });
	} catch (err) {
		return errorResponse(err);
	}
}
// [AI - END]
