// [AI ASSISTED CODE]
// Read side of the routine mirror. `routines.payload` holds Hevy's routine JSON verbatim,
// so we parse it into the shared types and tolerate a malformed blob by still listing it.
import { getDb } from './db.js';
import type { HevyRoutineExercise } from '#lib/types.js';

export interface MirroredRoutine {
	id: string;
	title: string;
	folder_id: number | null;
	updated_at: string | null;
	created_at: string | null;
	/** Local-only flag: hidden rows stay in the mirror and in Hevy, just out of the UI list. */
	hidden: boolean;
	exerciseCount: number;
	setCount: number;
	exercises: HevyRoutineExercise[];
}

type RoutineRow = {
	id: string;
	title: string;
	folder_id: number | null;
	payload: string;
	updated_at: string | null;
	created_at: string | null;
	hidden: number;
};

const ROUTINE_COLUMNS = 'id, title, folder_id, payload, updated_at, created_at, hidden';

function toMirrored(r: RoutineRow): MirroredRoutine {
	let exercises: HevyRoutineExercise[] = [];
	try {
		const parsed = JSON.parse(r.payload) as { exercises?: HevyRoutineExercise[] };
		exercises = Array.isArray(parsed.exercises) ? parsed.exercises : [];
	} catch {
		/* malformed payload — still listable */
	}
	return {
		id: r.id,
		title: r.title,
		folder_id: r.folder_id,
		updated_at: r.updated_at,
		created_at: r.created_at,
		hidden: r.hidden === 1,
		exerciseCount: exercises.length,
		setCount: exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0),
		exercises
	};
}

// [AI - BEGIN]
/**
 * Lists mirrored routines. `visibility: 'hidden'` returns only the locally hidden ones,
 * mirroring the drafts pattern; the default lists the visible ones.
 */
export function mirroredRoutines(limit = 60, visibility: 'visible' | 'hidden' = 'visible'): MirroredRoutine[] {
	const rows = getDb()
		.prepare(
			`SELECT ${ROUTINE_COLUMNS} FROM routines WHERE hidden = ? ORDER BY updated_at DESC LIMIT ?`
		)
		.all(visibility === 'hidden' ? 1 : 0, limit) as RoutineRow[];
	return rows.map(toMirrored);
}

/** Hides or shows a mirrored routine in the UI. Hevy itself is never touched. */
export function setRoutineHidden(id: string, hidden: boolean): MirroredRoutine | null {
	const res = getDb().prepare('UPDATE routines SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
	if (res.changes === 0) return null;
	const row = getDb()
		.prepare(`SELECT ${ROUTINE_COLUMNS} FROM routines WHERE id = ?`)
		.get(id) as RoutineRow | undefined;
	return row ? toMirrored(row) : null;
}
// [AI - END]
