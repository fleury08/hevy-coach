// [AI ASSISTED CODE]
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb } from '../src/lib/server/db.js';
import { recomputeLocalDates, upsertTemplate, upsertWorkout } from '../src/lib/server/sync.js';
import {
	exerciseProgression,
	exerciseSummaries,
	muscleGroupBalance,
	overview,
	sessionDetail,
	sessionPage,
	workingSets,
	personalRecords,
	searchExercises,
	categoryOf
} from '../src/lib/server/analytics.js';
import { addDays, todayIn } from '../src/lib/server/dates.js';
import type { HevyExerciseTemplate, HevyWorkout } from '../src/lib/types.js';

const TZ = 'UTC';

function day(offset: number): string {
	return addDays(todayIn(TZ), offset);
}

/** Hevy timestamps come with an explicit offset — mirror that here. */
function at(date: string, hour = 7): string {
	return `${date}T${String(hour).padStart(2, '0')}:00:00+00:00`;
}

function exercise(
	index: number,
	id: string,
	title: string,
	sets: Array<{ weight: number; reps: number; rpe?: number; type?: string }>
): HevyWorkout['exercises'][number] {
	return {
		index,
		title,
		notes: null,
		exercise_template_id: id,
		superset_id: null,
		sets: sets.map((s, i) => ({
			index: i,
			type: (s.type ?? 'normal') as 'normal',
			weight_kg: s.weight,
			reps: s.reps,
			distance_meters: null,
			duration_seconds: null,
			rpe: s.rpe ?? null,
			custom_metric: null
		}))
	};
}

const TEMPLATES: Array<Partial<HevyExerciseTemplate> & { id: string }> = [
	{ id: 'T1', title: 'Bench Press (Barbell)', primary_muscle_group: 'chest', equipment: 'barbell', type: 'weight_reps' },
	{ id: 'T2', title: 'Barbell Curl', primary_muscle_group: 'biceps', equipment: 'barbell', type: 'weight_reps' },
	{ id: 'T3', title: 'Squat (Barbell)', primary_muscle_group: 'quadriceps', equipment: 'barbell', type: 'weight_reps' }
];

const WORKOUTS: HevyWorkout[] = [
	{
		id: 'w1',
		title: 'Push',
		routine_id: null,
		description: null,
		start_time: at(day(-21)),
		end_time: at(day(-21), 8),
		updated_at: at(day(-21)),
		created_at: at(day(-21)),
		exercises: [
			exercise(0, 'T1', 'Bench Press (Barbell)', [
				{ weight: 60, reps: 10, type: 'warmup' },
				{ weight: 80, reps: 10 },
				{ weight: 80, reps: 10 },
				{ weight: 80, reps: 10 }
			]),
			exercise(1, 'T2', 'Barbell Curl', [
				{ weight: 30, reps: 12 },
				{ weight: 30, reps: 12 },
				{ weight: 30, reps: 12 }
			]),
			exercise(2, 'T3', 'Squat (Barbell)', [
				{ weight: 100, reps: 8 },
				{ weight: 100, reps: 8 },
				{ weight: 100, reps: 8 }
			])
		]
	},
	{
		id: 'w2',
		title: 'Legs',
		routine_id: null,
		description: null,
		start_time: at(day(-14)),
		end_time: at(day(-14), 8),
		updated_at: at(day(-14)),
		created_at: at(day(-14)),
		exercises: [
			exercise(0, 'T1', 'Bench Press (Barbell)', [
				{ weight: 82.5, reps: 10 },
				{ weight: 82.5, reps: 10 },
				{ weight: 82.5, reps: 10 }
			]),
			exercise(1, 'T3', 'Squat (Barbell)', [
				{ weight: 102.5, reps: 8 },
				{ weight: 102.5, reps: 8 },
				{ weight: 102.5, reps: 8 }
			])
		]
	},
	{
		id: 'w3',
		title: 'Full',
		routine_id: null,
		description: 'Felt tired',
		start_time: at(day(-7)),
		end_time: at(day(-7), 9),
		updated_at: at(day(-7)),
		created_at: at(day(-7)),
		exercises: [
			exercise(0, 'T1', 'Bench Press (Barbell)', [
				{ weight: 85, reps: 8, rpe: 8 },
				{ weight: 85, reps: 8, rpe: 8 },
				{ weight: 85, reps: 8, rpe: 8 }
			]),
			exercise(1, 'T3', 'Squat (Barbell)', [
				{ weight: 105, reps: 8, rpe: 9 },
				{ weight: 105, reps: 8, rpe: 9 },
				{ weight: 105, reps: 8, rpe: 9 }
			])
		]
	}
];

beforeAll(() => {
	process.env.TZ = TZ;
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevytest-'), 'test.db');
	const db = getDb();
	for (const t of TEMPLATES) upsertTemplate(db, t);
	for (const w of WORKOUTS) upsertWorkout(db, w, TZ);
});

afterAll(() => closeDb());

describe('overview', () => {
	it('counts workouts and excludes warmups from working sets', () => {
		const ov = overview();
		expect(ov.workouts).toBe(3);
		// 9 + 6 + 6 working sets; the 60 kg warmup is not counted.
		expect(ov.workingSets).toBe(21);
		expect(ov.tonnage).toBe(15375);
		expect(ov.sessionsLast28d).toBe(3);
	});

	it('records the gap since the last session', () => {
		expect(overview().gapDays).toBe(7);
	});
});

describe('working sets query', () => {
	it('drops warmup sets', () => {
		const rows = workingSets();
		expect(rows.length).toBe(21);
		expect(rows.some((r) => r.weight_kg === 60)).toBe(false);
	});

	it('joins muscle group metadata', () => {
		const chest = workingSets().filter((r) => r.primary_muscle_group === 'chest');
		expect(chest.length).toBe(9);
	});
});

describe('muscle group balance', () => {
	it('averages weekly sets over the window', () => {
		const chest = muscleGroupBalance(4).find((r) => r.muscle_group === 'chest');
		expect(chest?.setsLast4w).toBe(9);
		expect(chest?.avgSetsPerWeek).toBeCloseTo(2.3, 1);
		expect(chest?.daysSince).toBe(7);
	});

	it('classifies muscle groups into push/pull/legs', () => {
		expect(categoryOf('chest')).toBe('push');
		expect(categoryOf('lats')).toBe('pull');
		expect(categoryOf('quadriceps')).toBe('legs');
		expect(categoryOf(null)).toBe('other');
	});

	it('counts distinct sessions per muscle', () => {
		const quads = muscleGroupBalance(4).find((r) => r.muscle_group === 'quadriceps');
		expect(quads?.sessionsLast4w).toBe(3);
	});
});

describe('exercise progression', () => {
	it('produces one point per session with Epley estimates', () => {
		const prog = exerciseProgression('T1', 10);
		expect(prog.length).toBe(3);
		// 80×10 → 106.7, 82.5×10 → 110.0, 85×8 → 107.7 (reps dropped, so the estimate dips).
		expect(prog[0].est_1rm_kg).toBe(106.7);
		expect(prog[1].est_1rm_kg).toBe(110);
		expect(prog[2].est_1rm_kg).toBe(107.7);
	});

	it('ignores warmups when picking the top set', () => {
		expect(exerciseProgression('T1', 10)[0].best_weight_kg).toBe(80);
	});

	it('carries average RPE when logged', () => {
		expect(exerciseProgression('T1', 10)[2].avg_rpe).toBe(8);
		expect(exerciseProgression('T3', 10)[2].avg_rpe).toBe(9);
	});

	it('returns nothing for an unknown exercise', () => {
		expect(exerciseProgression('NOPE', 10)).toEqual([]);
	});
});

describe('summaries and records', () => {
	it('summarises each trained exercise', () => {
		const summaries = exerciseSummaries({ limit: 20 });
		expect(summaries.length).toBe(3);
		const bench = summaries.find((s) => s.exercise_template_id === 'T1');
		expect(bench?.sessions).toBe(3);
		expect(bench?.best_weight_kg).toBe(85);
	});

	it('ranks personal records by estimated 1RM', () => {
		const records = personalRecords(10);
		// Squat 105×8 → ~133 kg beats everything else.
		expect(records[0].exercise_template_id).toBe('T3');
	});
});

describe('session views', () => {
	it('returns set-level detail including warmups and notes', () => {
		const detail = sessionDetail('w1');
		expect(detail?.exercises).toBe(3);
		expect(detail?.exerciseRows[0].sets.length).toBe(4);
		expect(detail?.exerciseRows[0].sets[0].type).toBe('warmup');
		expect(detail?.description).toBeNull();
	});

	it('paginates with a muscle filter', () => {
		expect(sessionPage({ limit: 2 }).total).toBe(3);
		expect(sessionPage({ limit: 2, muscleGroup: 'biceps' }).total).toBe(1);
		expect(sessionPage({ limit: 2, query: 'legs' }).total).toBe(1);
	});
});

describe('mirror integrity', () => {
	it('re-syncing the same workout does not duplicate sets', () => {
		const db = getDb();
		upsertWorkout(db, WORKOUTS[0], TZ);
		expect((db.prepare('SELECT COUNT(*) AS n FROM workout_sets').get() as { n: number }).n).toBe(22);
	});

	it('deleting a workout cascades to its sets', () => {
		const db = getDb();
		db.prepare('DELETE FROM workouts WHERE id = ?').run('w2');
		expect(
			(db.prepare('SELECT COUNT(*) AS n FROM workout_sets WHERE workout_id = ?').get('w2') as { n: number }).n
		).toBe(0);
		expect(overview().workouts).toBe(2);
	});

	it('recomputes cached dates when the timezone changes', () => {
		const db = getDb();
		// 23:30 UTC belongs to the next day in Tokyo.
		db.prepare('UPDATE workouts SET start_time = ? WHERE id = ?').run(
			`${day(-7)}T23:30:00+00:00`,
			'w3'
		);
		recomputeLocalDates('Asia/Tokyo');
		const row = db.prepare('SELECT start_date FROM workouts WHERE id = ?').get('w3') as { start_date: string };
		expect(row.start_date).toBe(day(-6));
		recomputeLocalDates(TZ);
	});
});

// [AI ASSISTED CODE]
describe('exercise search', () => {
	it('matches paraphrased titles that drop the parentheses', () => {
		expect(searchExercises('Bench Press Barbell').map((r) => r.title)).toContain('Bench Press (Barbell)');
	});

	it('is word-order insensitive', () => {
		expect(searchExercises('Barbell Bench Press').map((r) => r.title)).toContain('Bench Press (Barbell)');
	});

	it('matches a single word', () => {
		expect(searchExercises('curl', 5).map((r) => r.title)).toContain('Barbell Curl');
	});

	it('returns nothing for an empty query', () => {
		expect(searchExercises('   ')).toEqual([]);
	});
});
