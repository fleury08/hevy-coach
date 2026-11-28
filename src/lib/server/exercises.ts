// [AI ASSISTED CODE]
import { getDb } from './db.js';
import * as hevy from './hevy.js';
import { exerciseProgression } from './analytics.js';

export interface ExerciseCard {
	template: {
		id: string;
		title: string;
		type: string | null;
		primary_muscle_group: string | null;
		secondary_muscle_groups: string[];
		equipment: string | null;
		is_custom: boolean;
		thumbnail_url: string | null;
	};
	progression: ReturnType<typeof exerciseProgression>;
}

/**
 * Exercise metadata plus its progression. Falls back to a live Hevy fetch (and caches
 * the result) when the exercise has only been seen as a bare id inside a workout.
 */
export async function exerciseDetail(id: string): Promise<ExerciseCard | null> {
	const row = getDb()
		.prepare(
			`SELECT id, title, type, primary_muscle_group, secondary_muscle_groups, equipment, thumbnail_url, is_custom
			 FROM exercise_templates WHERE id = ?`
		)
		.get(id) as
		| {
				id: string;
				title: string;
				type: string | null;
				primary_muscle_group: string | null;
				secondary_muscle_groups: string;
				equipment: string | null;
				thumbnail_url: string | null;
				is_custom: number;
		  }
		| undefined;

	if (!row) {
		try {
			const live = await hevy.getExerciseTemplate(id);
			getDb()
				.prepare(
					`INSERT INTO exercise_templates
						(id, title, type, primary_muscle_group, secondary_muscle_groups, equipment, is_custom, thumbnail_url, synced_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT(id) DO UPDATE SET title = excluded.title, synced_at = excluded.synced_at`
				)
				.run(
					live.id,
					live.title,
					live.type,
					live.primary_muscle_group,
					JSON.stringify(live.secondary_muscle_groups ?? []),
					live.equipment,
					live.is_custom ? 1 : 0,
					live.thumbnail_url,
					new Date().toISOString()
				);
			return { template: live, progression: exerciseProgression(id, 24) };
		} catch {
			return null;
		}
	}

	return {
		template: {
			id: row.id,
			title: row.title,
			type: row.type,
			primary_muscle_group: row.primary_muscle_group,
			secondary_muscle_groups: parseArray(row.secondary_muscle_groups),
			equipment: row.equipment,
			is_custom: Boolean(row.is_custom),
			thumbnail_url: row.thumbnail_url
		},
		progression: exerciseProgression(id, 24)
	};
}

function parseArray(raw: string): string[] {
	try {
		const v = JSON.parse(raw);
		return Array.isArray(v) ? (v as string[]) : [];
	} catch {
		return [];
	}
}
