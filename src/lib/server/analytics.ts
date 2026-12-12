// [AI ASSISTED CODE]
// Analytics over the local mirror. Raw rows come from SQL; week bucketing and
// progression maths happen here so they can be unit-tested without a running server.
import { getDb } from './db.js';
import { addDays, estimate1rm, round1, todayIn, weekStart } from './dates.js';
import { timezone } from './config.js';
import type { ExerciseSummaryRow, MuscleGroupVolumeRow } from '#lib/types.js';

/** Working sets = everything except warmups. This is what volume is counted on. */
const WORKING = "s.type != 'warmup'";

export type Category = 'push' | 'pull' | 'legs' | 'core' | 'conditioning' | 'other';

const CATEGORY_OF: Record<string, Category> = {
	chest: 'push',
	shoulders: 'push',
	triceps: 'push',
	lats: 'pull',
	upper_back: 'pull',
	traps: 'pull',
	lower_back: 'pull',
	biceps: 'pull',
	forearms: 'pull',
	quadriceps: 'legs',
	hamstrings: 'legs',
	glutes: 'legs',
	calves: 'legs',
	adductors: 'legs',
	abductors: 'legs',
	abdominals: 'core',
	cardio: 'conditioning',
	neck: 'other',
	full_body: 'other',
	other: 'other'
};

export function categoryOf(muscleGroup: string | null | undefined): Category {
	if (!muscleGroup) return 'other';
	return CATEGORY_OF[muscleGroup] ?? 'other';
}

export interface WorkingSetRow {
	workout_id: string;
	workout_title: string;
	start_time: string;
	start_date: string;
	exercise_template_id: string;
	exercise_title: string;
	primary_muscle_group: string | null;
	type: string;
	weight_kg: number | null;
	reps: number | null;
	rpe: number | null;
}

export function workingSets(opts: { since?: string; until?: string; templateId?: string } = {}): WorkingSetRow[] {
	const clauses: string[] = [WORKING];
	const params: unknown[] = [];
	if (opts.since) {
		clauses.push('s.start_date >= ?');
		params.push(opts.since);
	}
	if (opts.until) {
		clauses.push('s.start_date <= ?');
		params.push(opts.until);
	}
	if (opts.templateId) {
		clauses.push('s.exercise_template_id = ?');
		params.push(opts.templateId);
	}
	return getDb()
		.prepare(
			`SELECT s.workout_id, w.title AS workout_title, s.start_time, s.start_date,
			        s.exercise_template_id, s.exercise_title,
			        t.primary_muscle_group, s.type, s.weight_kg, s.reps, s.rpe
			 FROM workout_sets s
			 JOIN workouts w ON w.id = s.workout_id
			 LEFT JOIN exercise_templates t ON t.id = s.exercise_template_id
			 WHERE ${clauses.join(' AND ')}
			 ORDER BY s.start_time ASC, s.exercise_pos ASC, s.set_index ASC`
		)
		.all(...params) as WorkingSetRow[];
}

export interface Overview {
	workouts: number;
	workingSets: number;
	tonnage: number;
	totalDurationMinutes: number;
	firstWorkout: string | null;
	lastWorkout: string | null;
	sessionsLast28d: number;
	sessionsLast7d: number;
	avgDurationMinutes: number;
	avgSetsPerSession: number;
	streakDays: number;
	gapDays: number | null;
	earliestDate: string | null;
}

export function overview(): Overview {
	const db = getDb();
	const row = db
		.prepare(
			`SELECT COUNT(*) AS workouts,
			        COALESCE(SUM(working_sets), 0) AS working_sets,
			        COALESCE(SUM(total_tonnage), 0) AS tonnage,
			        COALESCE(SUM(duration_seconds), 0) AS duration,
			        MIN(start_date) AS first_date,
			        MAX(start_date) AS last_date,
			        AVG(duration_seconds) AS avg_duration,
			        AVG(working_sets) AS avg_sets
			 FROM workouts`
		)
		.get() as {
		workouts: number;
		working_sets: number;
		tonnage: number;
		duration: number;
		first_date: string | null;
		last_date: string | null;
		avg_duration: number | null;
		avg_sets: number | null;
	};

	const today = todayIn(timezone());
	const gapDays = row.last_date ? daysBetweenSafe(row.last_date, today) : null;
	const streak = currentStreak(dbDistinctDates(db), today);

	const last28 = db
		.prepare('SELECT COUNT(*) AS n FROM workouts WHERE start_date >= ?')
		.get(addDays(today, -28)) as { n: number };
	const last7 = db
		.prepare('SELECT COUNT(*) AS n FROM workouts WHERE start_date >= ?')
		.get(addDays(today, -7)) as { n: number };

	return {
		workouts: row.workouts,
		workingSets: row.working_sets,
		tonnage: Math.round(row.tonnage),
		totalDurationMinutes: Math.round(row.duration / 60),
		firstWorkout: row.first_date,
		lastWorkout: row.last_date,
		sessionsLast28d: last28.n,
		sessionsLast7d: last7.n,
		avgDurationMinutes: row.avg_duration ? Math.round(row.avg_duration / 60) : 0,
		avgSetsPerSession: row.avg_sets ? Math.round(row.avg_sets * 10) / 10 : 0,
		streakDays: streak,
		gapDays,
		earliestDate: row.first_date
	};
}

function daysBetweenSafe(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

function dbDistinctDates(db = getDb()): string[] {
	return (
		db
			.prepare('SELECT DISTINCT start_date AS d FROM workouts ORDER BY start_date DESC')
			.all() as Array<{ d: string }>
	).map((r) => r.d);
}

/**
 * Consecutive calendar days with at least one session, counted backwards from the
 * most recent session. A rest day ends the streak (that is the point: it flags detraining).
 */
function currentStreak(dates: string[], _today: string): number {
	if (!dates.length) return 0;
	const set = new Set(dates);
	let cursor = dates[0];
	let n = 0;
	while (set.has(cursor)) {
		n += 1;
		cursor = addDays(cursor, -1);
	}
	return n;
}

export interface WeeklyRow {
	week_start: string;
	sessions: number;
	working_sets: number;
	tonnage: number;
	reps: number;
	minutes: number;
	avg_rpe: number | null;
}

export function weeklyVolumes(weeks = 12): WeeklyRow[] {
	const today = todayIn(timezone());
	const since = weekStart(addDays(today, -(weeks - 1) * 7));
	const buckets = new Map<string, WeeklyRow>();
	for (let i = 0; i < weeks; i++) {
		const ws = weekStart(addDays(since, i * 7));
		if (!buckets.has(ws))
			buckets.set(ws, { week_start: ws, sessions: 0, working_sets: 0, tonnage: 0, reps: 0, minutes: 0, avg_rpe: null });
	}

	const sessions = getDb()
		.prepare('SELECT start_date, duration_seconds FROM workouts WHERE start_date >= ?')
		.all(since) as Array<{ start_date: string; duration_seconds: number | null }>;
	for (const s of sessions) {
		const b = buckets.get(weekStart(s.start_date));
		if (!b) continue;
		b.sessions += 1;
		b.minutes += (s.duration_seconds ?? 0) / 60;
	}

	const sets = workingSets({ since });
	const rpeSum = new Map<string, { sum: number; n: number }>();
	for (const s of sets) {
		const b = buckets.get(weekStart(s.start_date));
		if (!b) continue;
		b.working_sets += 1;
		b.reps += s.reps ?? 0;
		b.tonnage += (s.weight_kg ?? 0) * (s.reps ?? 0);
		if (s.rpe !== null && s.rpe !== undefined) {
			const cur = rpeSum.get(b.week_start) ?? { sum: 0, n: 0 };
			cur.sum += s.rpe;
			cur.n += 1;
			rpeSum.set(b.week_start, cur);
		}
	}
	for (const [ws, v] of rpeSum) {
		const b = buckets.get(ws);
		if (b) b.avg_rpe = round1(v.sum / v.n);
	}
	return [...buckets.values()].sort((a, b) => a.week_start.localeCompare(b.week_start));
}

/** Weekly working sets per muscle group — the primary hypertrophy signal. */
export function muscleGroupWeekly(weeks = 12): MuscleGroupVolumeRow[] {
	const today = todayIn(timezone());
	const since = weekStart(addDays(today, -(weeks - 1) * 7));
	const sets = workingSets({ since });
	const map = new Map<string, MuscleGroupVolumeRow>();
	for (const s of sets) {
		const ws = weekStart(s.start_date);
		const mg = s.primary_muscle_group ?? 'unknown';
		const key = `${ws}|${mg}`;
		const cur =
			map.get(key) ?? { week_start: ws, muscle_group: mg, sets: 0, reps: 0, tonnage: 0 };
		cur.sets += 1;
		cur.reps += s.reps ?? 0;
		cur.tonnage += (s.weight_kg ?? 0) * (s.reps ?? 0);
		map.set(key, cur);
	}
	return [...map.values()].sort(
		(a, b) => a.week_start.localeCompare(b.week_start) || b.sets - a.sets
	);
}

export interface MuscleGroupBalance {
	muscle_group: string;
	category: Category;
	setsThisWeek: number;
	setsLast4w: number;
	avgSetsPerWeek: number;
	lastPerformed: string | null;
	daysSince: number | null;
	sessionsLast4w: number;
}

/**
 * Per-muscle-group load, plus how long since it was last trained.
 * Used by the coach to find neglected or over-accumulated groups.
 */
export function muscleGroupBalance(weeks = 4): MuscleGroupBalance[] {
	const today = todayIn(timezone());
	const since = addDays(today, -weeks * 7);
	const sets = workingSets({ since });
	const thisWeekStart = weekStart(today);
	const map = new Map<string, MuscleGroupBalance & { rpe: number[] }>();

	for (const s of sets) {
		const mg = s.primary_muscle_group ?? 'unknown';
		const cur =
			map.get(mg) ??
			({
				muscle_group: mg,
				category: categoryOf(mg),
				setsThisWeek: 0,
				setsLast4w: 0,
				avgSetsPerWeek: 0,
				lastPerformed: null,
				daysSince: null,
				sessionsLast4w: 0,
				rpe: []
			} as MuscleGroupBalance & { rpe: number[] });
		cur.setsLast4w += 1;
		if (weekStart(s.start_date) === thisWeekStart) cur.setsThisWeek += 1;
		if (!cur.lastPerformed || s.start_date > cur.lastPerformed) cur.lastPerformed = s.start_date;
		map.set(mg, cur);
	}

	for (const [mg, v] of map) {
		v.avgSetsPerWeek = Math.round((v.setsLast4w / weeks) * 10) / 10;
		v.daysSince = v.lastPerformed ? daysBetweenSafe(v.lastPerformed, today) : null;
		v.sessionsLast4w = (
			getDb()
				.prepare(
					`SELECT COUNT(DISTINCT s.workout_id) AS n
					 FROM workout_sets s
					 JOIN exercise_templates t ON t.id = s.exercise_template_id
					 WHERE t.primary_muscle_group = ? AND s.type != 'warmup' AND s.start_date >= ?`
				)
				.get(mg, since) as { n: number }
		).n;
	}

	return [...map.values()]
		.sort((a, b) => (b.daysSince ?? 999) - (a.daysSince ?? 999) || b.setsLast4w - a.setsLast4w);
}

export interface ProgressionPoint {
	date: string;
	workout_id: string;
	best_weight_kg: number | null;
	best_reps: number | null;
	est_1rm_kg: number | null;
	sets: number;
	total_volume: number;
	avg_rpe: number | null;
}

/** One point per session: the heaviest effective set and its estimated 1RM. */
export function exerciseProgression(templateId: string, limit = 12): ProgressionPoint[] {
	const rows = getDb()
		.prepare(
			`SELECT s.workout_id, s.start_date, s.weight_kg, s.reps, s.rpe
			 FROM workout_sets s
			 WHERE s.exercise_template_id = ? AND s.type != 'warmup'
			 ORDER BY s.start_date ASC, s.set_index ASC`
		)
		.all(templateId) as Array<{
		workout_id: string;
		start_date: string;
		weight_kg: number | null;
		reps: number | null;
		rpe: number | null;
	}>;

	const bySession = new Map<
		string,
		ProgressionPoint & {
			maxWeight: number | null;
			maxWeightReps: number | null;
			best1rm: number | null;
			best1rmWeight: number | null;
			best1rmReps: number | null;
			rpeSum: number;
			rpeN: number;
		}
	>();
	for (const r of rows) {
		const cur =
			bySession.get(r.workout_id) ??
			({
				date: r.start_date,
				workout_id: r.workout_id,
				best_weight_kg: null,
				best_reps: null,
				est_1rm_kg: null,
				sets: 0,
				total_volume: 0,
				avg_rpe: null,
				maxWeight: null,
				maxWeightReps: null,
				best1rm: null,
				best1rmWeight: null,
				best1rmReps: null,
				rpeSum: 0,
				rpeN: 0
			});
		cur.sets += 1;
		cur.total_volume += (r.weight_kg ?? 0) * (r.reps ?? 0);

		if (r.weight_kg !== null && (cur.maxWeight === null || r.weight_kg > cur.maxWeight)) {
			cur.maxWeight = r.weight_kg;
			cur.maxWeightReps = r.reps;
		}

		const oneRm = estimate1rm(r.weight_kg, r.reps);
		if (oneRm !== null && (cur.best1rm === null || oneRm > cur.best1rm)) {
			cur.best1rm = oneRm;
			cur.best1rmWeight = r.weight_kg;
			cur.best1rmReps = r.reps;
		}

		if (r.rpe !== null && r.rpe !== undefined) {
			cur.rpeSum += r.rpe;
			cur.rpeN += 1;
		}
		bySession.set(r.workout_id, cur);
	}

	const points = [...bySession.values()]
		.sort((a, b) => a.date.localeCompare(b.date))
		.map((p) => ({
			date: p.date,
			workout_id: p.workout_id,
			// The set the progression signal comes from: heaviest set, with the
			// reps that produced the best estimated 1RM when they differ.
			best_weight_kg: round1(p.best1rmWeight ?? p.maxWeight),
			best_reps: p.best1rmReps ?? p.maxWeightReps,
			est_1rm_kg: round1(p.best1rm),
			sets: p.sets,
			total_volume: Math.round(p.total_volume),
			avg_rpe: p.rpeN ? round1(p.rpeSum / p.rpeN) : null
		}));
	return points.slice(-limit);
}

export function exerciseSummaries(opts: { limit?: number; muscleGroup?: string } = {}): ExerciseSummaryRow[] {
	const db = getDb();
	const limit = opts.limit ?? 60;
	const clauses: string[] = ["s.type != 'warmup'"];
	const params: unknown[] = [];
	if (opts.muscleGroup) {
		clauses.push('t.primary_muscle_group = ?');
		params.push(opts.muscleGroup);
	}
	const rows = db
		.prepare(
			`SELECT s.exercise_template_id AS exercise_template_id,
			        COALESCE(t.title, s.exercise_title) AS title,
			        t.primary_muscle_group AS primary_muscle_group,
			        COUNT(*) AS sets,
			        COUNT(DISTINCT s.workout_id) AS sessions,
			        MAX(s.start_date) AS last_performed,
			        MAX(s.weight_kg) AS best_weight_kg,
			        AVG(s.rpe) AS avg_rpe
			 FROM workout_sets s
			 LEFT JOIN exercise_templates t ON t.id = s.exercise_template_id
			 WHERE ${clauses.join(' AND ')}
			 GROUP BY s.exercise_template_id
			 ORDER BY last_performed DESC
			 LIMIT ?`
		)
		.all(...params, limit) as Array<{
		exercise_template_id: string;
		title: string;
		primary_muscle_group: string | null;
		sets: number;
		sessions: number;
		last_performed: string | null;
		best_weight_kg: number | null;
		avg_rpe: number | null;
	}>;

	return rows.map((r) => {
		const prog = exerciseProgression(r.exercise_template_id, 8);
		const latest = prog[prog.length - 1];
		const ref = prog[Math.max(0, prog.length - 5)];
		return {
			exercise_template_id: r.exercise_template_id,
			title: r.title,
			primary_muscle_group: r.primary_muscle_group,
			sessions: r.sessions,
			sets: r.sets,
			last_performed: r.last_performed,
			last_weight_kg: latest?.best_weight_kg ?? null,
			last_reps: latest?.best_reps ?? null,
			best_weight_kg: round1(r.best_weight_kg),
			est_1rm_kg: latest?.est_1rm_kg ?? null,
			prev_1rm_kg: ref?.est_1rm_kg ?? null,
			avg_rpe: r.avg_rpe === null ? null : round1(r.avg_rpe)
		};
	});
}

export interface RecordRow {
	date: string;
	exercise_template_id: string;
	title: string;
	weight_kg: number;
	reps: number;
	est_1rm_kg: number | null;
}

/** All-time heaviest effective sets per exercise. */
export function personalRecords(limit = 20): RecordRow[] {
	return getDb()
		.prepare(
			`SELECT s.start_date AS date, s.exercise_template_id, COALESCE(t.title, s.exercise_title) AS title,
			        s.weight_kg, s.reps,
			        CASE WHEN s.weight_kg IS NULL OR s.reps IS NULL OR s.reps <= 0 OR s.reps > 20 THEN NULL
			             ELSE s.weight_kg * (1.0 + s.reps / 30.0) END AS est_1rm_kg
			 FROM workout_sets s
			 LEFT JOIN exercise_templates t ON t.id = s.exercise_template_id
			 WHERE s.type != 'warmup' AND s.weight_kg IS NOT NULL AND s.reps > 0 AND s.reps <= 20
			 ORDER BY est_1rm_kg DESC, s.weight_kg DESC
			 LIMIT ?`
		)
		.all(limit) as RecordRow[];
}

export interface SessionRow {
	id: string;
	title: string;
	start_date: string;
	start_time: string;
	duration_minutes: number;
	working_sets: number;
	tonnage: number;
	rpe_avg: number | null;
	exercises: number;
}

export function recentSessions(limit = 20, since?: string): SessionRow[] {
	const rows = getDb()
		.prepare(
			`SELECT w.id, w.title, w.start_date, w.start_time, w.duration_seconds,
			        w.working_sets, w.total_tonnage, w.rpe_avg,
			        (SELECT COUNT(*) FROM workout_exercises e WHERE e.workout_id = w.id) AS exercises
			 FROM workouts w
			 ${since ? 'WHERE w.start_date >= ?' : ''}
			 ORDER BY w.start_time DESC
			 LIMIT ?`
		)
		.all(...(since ? [since, limit] : [limit])) as Array<{
		id: string;
		title: string;
		start_date: string;
		start_time: string;
		duration_seconds: number | null;
		working_sets: number;
		total_tonnage: number;
		rpe_avg: number | null;
		exercises: number;
	}>;
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		start_date: r.start_date,
		start_time: r.start_time,
		duration_minutes: Math.round((r.duration_seconds ?? 0) / 60),
		working_sets: r.working_sets,
		tonnage: Math.round(r.total_tonnage),
		rpe_avg: r.rpe_avg,
		exercises: r.exercises
	}));
}

export interface SessionDetail extends SessionRow {
	description: string | null;
	routine_id: string | null;
	exerciseRows: Array<{
		title: string;
		exercise_template_id: string;
		muscle_group: string | null;
		notes: string | null;
		sets: Array<{ index: number; type: string; weight_kg: number | null; reps: number | null; rpe: number | null }>;
	}>;
}

export function sessionDetail(workoutId: string): SessionDetail | null {
	const db = getDb();
	const w = db
		.prepare(
			`SELECT id, title, start_date, start_time, duration_seconds, working_sets, total_tonnage, rpe_avg, description, routine_id
			 FROM workouts WHERE id = ?`
		)
		.get(workoutId) as
		| {
				id: string;
				title: string;
				start_date: string;
				start_time: string;
				duration_seconds: number | null;
				working_sets: number;
				total_tonnage: number;
				rpe_avg: number | null;
				description: string | null;
				routine_id: string | null;
		  }
		| undefined;
	if (!w) return null;

	const ex = db
		.prepare(
			`SELECT e.pos, e.title, e.exercise_template_id, e.notes, t.primary_muscle_group
			 FROM workout_exercises e
			 LEFT JOIN exercise_templates t ON t.id = e.exercise_template_id
			 WHERE e.workout_id = ?
			 ORDER BY e.pos ASC`
		)
		.all(workoutId) as Array<{
		pos: number;
		title: string;
		exercise_template_id: string;
		notes: string | null;
		primary_muscle_group: string | null;
	}>;
	const sets = db
		.prepare(
			`SELECT exercise_pos, set_index, type, weight_kg, reps, rpe
			 FROM workout_sets WHERE workout_id = ?
			 ORDER BY exercise_pos ASC, set_index ASC`
		)
		.all(workoutId) as Array<{
		exercise_pos: number;
		set_index: number;
		type: string;
		weight_kg: number | null;
		reps: number | null;
		rpe: number | null;
	}>;

	const byExercise = new Map<number, SessionDetail['exerciseRows'][number]>();
	for (const e of ex) {
		byExercise.set(e.pos, {
			title: e.title,
			exercise_template_id: e.exercise_template_id,
			muscle_group: e.primary_muscle_group,
			notes: e.notes,
			sets: []
		});
	}
	for (const s of sets) {
		const target = byExercise.get(s.exercise_pos);
		if (target)
			target.sets.push({
				index: s.set_index,
				type: s.type,
				weight_kg: s.weight_kg,
				reps: s.reps,
				rpe: s.rpe
			});
	}

	return {
		id: w.id,
		title: w.title,
		start_date: w.start_date,
		start_time: w.start_time,
		duration_minutes: Math.round((w.duration_seconds ?? 0) / 60),
		working_sets: w.working_sets,
		tonnage: Math.round(w.total_tonnage),
		rpe_avg: w.rpe_avg,
		exercises: ex.length,
		description: w.description,
		routine_id: w.routine_id,
		exerciseRows: [...byExercise.values()]
	};
}

export interface SearchableExercise {
	id: string;
	title: string;
	primary_muscle_group: string | null;
	equipment: string | null;
	type: string | null;
	sessions: number;
	last_performed: string | null;
}

const EXERCISE_SEARCH_SELECT = `SELECT t.id, t.title, t.primary_muscle_group, t.equipment, t.type,
        (SELECT COUNT(DISTINCT s.workout_id) FROM workout_sets s WHERE s.exercise_template_id = t.id) AS sessions,
        (SELECT MAX(s.start_date) FROM workout_sets s WHERE s.exercise_template_id = t.id) AS last_performed
      FROM exercise_templates t`;

/** Hevy puts modifiers in parentheses, so word order in a query is not reliable. */
function titleMatches(tokens: string[], joiner: 'AND' | 'OR', limit: number): SearchableExercise[] {
	const conditions = tokens.map(() => 't.title LIKE ? COLLATE NOCASE');
	const likes = tokens.map((t) => `%${t}%`);
	// SQLite evaluates these predicates as 0/1, so their sum ranks the most similar titles first.
	const score = conditions.map((c) => `(${c})`).join(' + ');
	return getDb()
		.prepare(
			`${EXERCISE_SEARCH_SELECT} WHERE ${conditions.join(` ${joiner} `)} ` +
				`ORDER BY (${score}) DESC, sessions DESC, t.title ASC LIMIT ?`
		)
		.all(...likes, ...likes, limit) as SearchableExercise[];
}

/**
 * Matches every word of the query separately (all words must appear), because Hevy titles read
 * `Shoulder Press (Machine Plates)` while models quote `Shoulder Press Machine Plates`.
 * Falls back to "any word" when the strict match is empty.
 */
export function searchExercises(query: string, limit = 25): SearchableExercise[] {
	const tokens = query
		.toLowerCase()
		.split(/[^\p{L}\p{N}]+/u)
		.map((t) => t.replace(/[%_]/g, ''))
		.filter(Boolean)
		.slice(0, 8);
	if (!tokens.length) return [];
	const strict = titleMatches(tokens, 'AND', limit);
	return strict.length ? strict : titleMatches(tokens, 'OR', limit);
}

export function bodyweightSeries(limit = 40): Array<{ date: string; weight_kg: number | null }> {
	const rows = getDb()
		.prepare('SELECT date, payload FROM body_measurements ORDER BY date DESC LIMIT ?')
		.all(limit) as Array<{ date: string; payload: string }>;
	return rows
		.map((r) => {
			try {
				const p = JSON.parse(r.payload) as { weight_kg?: number | null };
				return { date: r.date, weight_kg: p.weight_kg ?? null };
			} catch {
				return { date: r.date, weight_kg: null };
			}
		})
		.reverse();
}

export interface SessionPage {
	rows: SessionRow[];
	total: number;
	offset: number;
	limit: number;
}

/** Paginated session list for the History view, with optional text and muscle-group filters. */
export function sessionPage(opts: {
	limit?: number;
	offset?: number;
	query?: string;
	muscleGroup?: string;
	since?: string;
	until?: string;
} = {}): SessionPage {
	const limit = Math.min(100, Math.max(1, opts.limit ?? 20));
	const offset = Math.max(0, opts.offset ?? 0);
	const where: string[] = [];
	const params: unknown[] = [];

	if (opts.query) {
		where.push('(w.title LIKE ? OR EXISTS (SELECT 1 FROM workout_exercises e WHERE e.workout_id = w.id AND e.title LIKE ?))');
		const like = `%${opts.query.trim().replace(/[%_]/g, '')}%`;
		params.push(like, like);
	}
	if (opts.muscleGroup) {
		where.push(
			'EXISTS (SELECT 1 FROM workout_sets s JOIN exercise_templates t ON t.id = s.exercise_template_id WHERE s.workout_id = w.id AND t.primary_muscle_group = ?)'
		);
		params.push(opts.muscleGroup);
	}
	if (opts.since) {
		where.push('w.start_date >= ?');
		params.push(opts.since);
	}
	if (opts.until) {
		where.push('w.start_date <= ?');
		params.push(opts.until);
	}
	const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
	const db = getDb();
	const total = (db.prepare(`SELECT COUNT(*) AS n FROM workouts w ${clause}`).get(...params) as {
		n: number;
	}).n;
	const rows = db
		.prepare(
			`SELECT w.id, w.title, w.start_date, w.start_time, w.duration_seconds,
			        w.working_sets, w.total_tonnage, w.rpe_avg,
			        (SELECT COUNT(*) FROM workout_exercises e WHERE e.workout_id = w.id) AS exercises
			 FROM workouts w ${clause}
			 ORDER BY w.start_time DESC
			 LIMIT ? OFFSET ?`
		)
		.all(...params, limit, offset) as Array<{
		id: string;
		title: string;
		start_date: string;
		start_time: string;
		duration_seconds: number | null;
		working_sets: number;
		total_tonnage: number;
		rpe_avg: number | null;
		exercises: number;
	}>;

	return {
		rows: rows.map((r) => ({
			id: r.id,
			title: r.title,
			start_date: r.start_date,
			start_time: r.start_time,
			duration_minutes: Math.round((r.duration_seconds ?? 0) / 60),
			working_sets: r.working_sets,
			tonnage: Math.round(r.total_tonnage),
			rpe_avg: r.rpe_avg,
			exercises: r.exercises
		})),
		total,
		offset,
		limit
	};
}
