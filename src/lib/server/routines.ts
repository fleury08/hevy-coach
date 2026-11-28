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
	exerciseCount: number;
	setCount: number;
	exercises: HevyRoutineExercise[];
}

export function mirroredRoutines(limit = 60): MirroredRoutine[] {
	const rows = getDb()
		.prepare(
			'SELECT id, title, folder_id, payload, updated_at, created_at FROM routines ORDER BY updated_at DESC LIMIT ?'
		)
		.all(limit) as Array<{
		id: string;
		title: string;
		folder_id: number | null;
		payload: string;
		updated_at: string | null;
		created_at: string | null;
	}>;

	return rows.map((r) => {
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
			exerciseCount: exercises.length,
			setCount: exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0),
			exercises
		};
	});
}
