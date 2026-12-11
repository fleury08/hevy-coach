// [AI ASSISTED CODE]
import { listDrafts } from '#lib/server/drafts.js';
import { mirroredRoutines } from '#lib/server/routines.js';

export function load() {
	return {
		routines: mirroredRoutines(60),
		drafts: listDrafts(30),
		// [AI - BEGIN] Hidden drafts stay in the database; the UI only reveals them on demand.
		hiddenDrafts: listDrafts({ limit: 100, visibility: 'hidden' }),
		// Locally hidden mirrored routines — still in Hevy, just out of the "In Hevy" list.
		hiddenRoutines: mirroredRoutines(60, 'hidden')
		// [AI - END]
	};
}
