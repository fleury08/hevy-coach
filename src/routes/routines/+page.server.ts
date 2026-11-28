// [AI ASSISTED CODE]
import { listDrafts } from '#lib/server/drafts.js';
import { mirroredRoutines } from '#lib/server/routines.js';

export function load() {
	return { routines: mirroredRoutines(60), drafts: listDrafts(30) };
}
