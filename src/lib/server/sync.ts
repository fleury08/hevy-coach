// [AI ASSISTED CODE]
// Sync engine: Hevy is the source of truth, this mirrors it into SQLite.
// - full sync  → pages through workouts/templates/routines/folders/measurements
// - incremental→ /v1/workouts/events since the last cursor (handles updates + deletes)
import { getDb, getMeta, setMeta, type DB } from './db.js';
import { timezone } from './config.js';
import { localDate } from './dates.js';
import * as hevy from './hevy.js';
import type { HevyExerciseTemplate, HevyWorkout, HevyWorkoutEvent } from '#lib/types.js';

export interface SyncReport {
	mode: 'full' | 'incremental';
	workoutsWritten: number;
	workoutsDeleted: number;
	setsWritten: number;
	templatesWritten: number;
	routinesWritten: number;
	// [AI - BEGIN] routines removed locally because they no longer exist upstream
	routinesPruned: number;
	// [AI - END]
	measurementsWritten: number;
	startedAt: string;
	finishedAt: string;
	durationMs: number;
	errors: string[];
}

export interface SyncProgress {
	running: boolean;
	mode: 'full' | 'incremental' | null;
	stage: string;
	detail: string;
	startedAt: string | null;
	lastReport: SyncReport | null;
	lastError: string | null;
}

const PROGRESS_KEY = 'sync_progress';

function readProgress(): SyncProgress {
	const raw = getMeta(PROGRESS_KEY);
	if (!raw)
		return {
			running: false,
			mode: null,
			stage: 'idle',
			detail: '',
			startedAt: null,
			lastReport: null,
			lastError: null
		};
	try {
		return JSON.parse(raw) as SyncProgress;
	} catch {
		return {
			running: false,
			mode: null,
			stage: 'idle',
			detail: '',
			startedAt: null,
			lastReport: null,
			lastError: null
		};
	}
}

function writeProgress(patch: Partial<SyncProgress>): SyncProgress {
	const next = { ...readProgress(), ...patch };
	setMeta(PROGRESS_KEY, JSON.stringify(next));
	return next;
}

// [AI - BEGIN]
// Longest a sync can plausibly run before we call it dead (a full mirror of the whole
// library finishes in minutes, so 30 minutes is generous).
export const STALE_SYNC_MS = 30 * 60 * 1000;

function isStaleRun(p: SyncProgress): boolean {
	if (!p.running) return false;
	const started = p.startedAt ? Date.parse(p.startedAt) : NaN;
	return !Number.isFinite(started) || Date.now() - started > STALE_SYNC_MS;
}
// [AI - END]

/** Store an exercise template, or a bare stub discovered inside a workout. */
export function upsertTemplate(db: DB, t: Partial<HevyExerciseTemplate> & { id: string }): void {
	db.prepare(
		`INSERT INTO exercise_templates
			(id, title, type, primary_muscle_group, secondary_muscle_groups, equipment, is_custom, thumbnail_url, synced_at)
		 VALUES (@id, @title, @type, @primary_muscle_group, @secondary_muscle_groups, @equipment, @is_custom, @thumbnail_url, @synced_at)
		 ON CONFLICT(id) DO UPDATE SET
			title = excluded.title,
			type = COALESCE(excluded.type, exercise_templates.type),
			primary_muscle_group = COALESCE(excluded.primary_muscle_group, exercise_templates.primary_muscle_group),
			secondary_muscle_groups = CASE
				WHEN excluded.secondary_muscle_groups NOT IN ('[]', '') THEN excluded.secondary_muscle_groups
				ELSE exercise_templates.secondary_muscle_groups END,
			equipment = COALESCE(excluded.equipment, exercise_templates.equipment),
			is_custom = COALESCE(excluded.is_custom, exercise_templates.is_custom),
			thumbnail_url = COALESCE(excluded.thumbnail_url, exercise_templates.thumbnail_url),
			synced_at = excluded.synced_at`
	).run({
		id: t.id,
		title: t.title ?? 'Unknown exercise',
		type: t.type ?? null,
		primary_muscle_group: t.primary_muscle_group ?? null,
		secondary_muscle_groups: JSON.stringify(t.secondary_muscle_groups ?? []),
		equipment: t.equipment ?? null,
		is_custom: t.is_custom ? 1 : 0,
		thumbnail_url: t.thumbnail_url ?? null,
		synced_at: new Date().toISOString()
	});
}

export function upsertWorkout(db: DB, w: HevyWorkout, tz: string): { sets: number } {
	const startDate = localDate(w.start_time, tz);
	const start = Date.parse(w.start_time);
	const end = Date.parse(w.end_time);
	const duration =
		Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 1000)) : null;

	let totalSets = 0;
	let workingSets = 0;
	let totalReps = 0;
	let tonnage = 0;
	const rpes: number[] = [];

	for (const ex of w.exercises ?? []) {
		for (const s of ex.sets ?? []) {
			totalSets += 1;
			if (s.type !== 'warmup') {
				workingSets += 1;
				totalReps += s.reps ?? 0;
				tonnage += (s.weight_kg ?? 0) * (s.reps ?? 0);
				if (s.rpe !== null && s.rpe !== undefined) rpes.push(s.rpe);
			}
		}
	}

	const insWorkout = db.prepare(
		`INSERT INTO workouts
			(id, title, routine_id, description, start_time, start_date, end_time, updated_at, created_at,
			 duration_seconds, total_sets, working_sets, total_reps, total_tonnage, rpe_avg, synced_at)
		 VALUES
			(@id, @title, @routine_id, @description, @start_time, @start_date, @end_time, @updated_at, @created_at,
			 @duration_seconds, @total_sets, @working_sets, @total_reps, @total_tonnage, @rpe_avg, @synced_at)
		 ON CONFLICT(id) DO UPDATE SET
			title = excluded.title,
			routine_id = excluded.routine_id,
			description = excluded.description,
			start_time = excluded.start_time,
			start_date = excluded.start_date,
			end_time = excluded.end_time,
			updated_at = excluded.updated_at,
			duration_seconds = excluded.duration_seconds,
			total_sets = excluded.total_sets,
			working_sets = excluded.working_sets,
			total_reps = excluded.total_reps,
			total_tonnage = excluded.total_tonnage,
			rpe_avg = excluded.rpe_avg,
			synced_at = excluded.synced_at`
	);

	const insExercise = db.prepare(
		`INSERT INTO workout_exercises (workout_id, pos, title, exercise_template_id, superset_id, notes)
		 VALUES (?, ?, ?, ?, ?, ?)`
	);
	const insSet = db.prepare(
		`INSERT INTO workout_sets
			(workout_id, exercise_pos, exercise_template_id, exercise_title, set_index, type,
			 weight_kg, reps, rpe, distance_meters, duration_seconds, custom_metric, start_time, start_date)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	const delExercises = db.prepare('DELETE FROM workout_exercises WHERE workout_id = ?');
	const delSets = db.prepare('DELETE FROM workout_sets WHERE workout_id = ?');

	const run = db.transaction(() => {
		insWorkout.run({
			id: w.id,
			title: w.title ?? 'Workout',
			routine_id: w.routine_id ?? null,
			description: w.description ?? null,
			start_time: w.start_time,
			start_date: startDate,
			end_time: w.end_time ?? null,
			updated_at: w.updated_at ?? null,
			created_at: w.created_at ?? null,
			duration_seconds: duration,
			total_sets: totalSets,
			working_sets: workingSets,
			total_reps: totalReps,
			total_tonnage: Math.round(tonnage * 100) / 100,
			rpe_avg: rpes.length ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 100) / 100 : null,
			synced_at: new Date().toISOString()
		});
		delExercises.run(w.id);
		delSets.run(w.id);

		for (const ex of w.exercises ?? []) {
			insExercise.run(
				w.id,
				ex.index ?? 0,
				ex.title ?? 'Unknown exercise',
				ex.exercise_template_id,
				ex.superset_id ?? null,
				ex.notes ?? null
			);
			// Keep muscle-group metadata available even before the full template sync.
			upsertTemplate(db, { id: ex.exercise_template_id, title: ex.title ?? 'Unknown exercise' });
			for (const s of ex.sets ?? []) {
				insSet.run(
					w.id,
					ex.index ?? 0,
					ex.exercise_template_id,
					ex.title ?? 'Unknown exercise',
					s.index ?? 0,
					s.type ?? 'normal',
					s.weight_kg ?? null,
					s.reps ?? null,
					s.rpe ?? null,
					s.distance_meters ?? null,
					s.duration_seconds ?? null,
					s.custom_metric ?? null,
					w.start_time,
					startDate
				);
			}
		}
	});
	run();
	return { sets: totalSets };
}

/** Recompute cached calendar dates after the timezone setting changes. */
export function recomputeLocalDates(tz: string): void {
	const db = getDb();
	const rows = db.prepare('SELECT id, start_time FROM workouts').all() as Array<{
		id: string;
		start_time: string;
	}>;
	const updWorkout = db.prepare('UPDATE workouts SET start_date = ? WHERE id = ?');
	const updSets = db.prepare('UPDATE workout_sets SET start_date = ? WHERE workout_id = ?');
	const run = db.transaction(() => {
		for (const r of rows) {
			const d = localDate(r.start_time, tz);
			updWorkout.run(d, r.id);
			updSets.run(d, r.id);
		}
	});
	run();
}

async function syncTemplates(db: DB, onStage: (detail: string) => void): Promise<number> {
	let page = 1;
	let written = 0;
	for (;;) {
		const res = await hevy.listExerciseTemplates(page, hevy.MAX_TEMPLATE_PAGE, 80);
		for (const t of res.exercise_templates ?? []) {
			upsertTemplate(db, t);
			written += 1;
		}
		onStage(`${written} exercises`);
		if (page >= res.page_count) break;
		page += 1;
	}
	return written;
}

async function syncWorkoutsFull(db: DB, tz: string, onStage: (detail: string) => void) {
	let page = 1;
	let written = 0;
	let sets = 0;
	for (;;) {
		const res = await hevy.listWorkouts(page, hevy.MAX_PAGE, 120);
		for (const w of res.workouts ?? []) {
			sets += upsertWorkout(db, w, tz).sets;
			written += 1;
		}
		onStage(`${written} workouts`);
		if (page >= res.page_count) break;
		page += 1;
	}
	return { written, sets };
}

// [AI - BEGIN]
/**
 * Deletes mirror rows a full sync did not see upstream — i.e. routines deleted in the
 * Hevy app, which has no events endpoint like workouts do. Only call this after every
 * routines page was fetched successfully, so an API hiccup can't wipe the mirror.
 */
export function pruneRoutinesNotSeen(db: DB, syncStart: string): number {
	return db.prepare('DELETE FROM routines WHERE synced_at IS NULL OR synced_at < ?').run(syncStart).changes;
}
// [AI - END]

async function syncRoutines(db: DB, onStage: (detail: string) => void): Promise<{ written: number; pruned: number }> {
	// [AI - BEGIN] Captured before paging: every row seen upstream gets synced_at >= this.
	const syncStart = new Date().toISOString();
	// [AI - END]
	let page = 1;
	let written = 0;
	for (;;) {
		const res = await hevy.listRoutines(page, hevy.MAX_PAGE, 120);
		const ins = db.prepare(
			`INSERT INTO routines (id, title, folder_id, notes, payload, updated_at, created_at, synced_at)
			 VALUES (@id, @title, @folder_id, @notes, @payload, @updated_at, @created_at, @synced_at)
			 ON CONFLICT(id) DO UPDATE SET
				title = excluded.title, folder_id = excluded.folder_id, notes = excluded.notes,
				payload = excluded.payload, updated_at = excluded.updated_at, synced_at = excluded.synced_at`
		);
		for (const r of res.routines ?? []) {
			ins.run({
				id: r.id,
				title: r.title,
				folder_id: r.folder_id ?? null,
				notes: null,
				payload: JSON.stringify(r),
				updated_at: r.updated_at ?? null,
				created_at: r.created_at ?? null,
				synced_at: new Date().toISOString()
			});
			written += 1;
		}
		onStage(`${written} routines`);
		if (page >= res.page_count) break;
		page += 1;
	}
	// [AI - BEGIN] Routines gone upstream (deleted in the Hevy app) leave the mirror now.
	const pruned = pruneRoutinesNotSeen(db, syncStart);
	onStage(`${written} routines · ${pruned} pruned`);
	return { written, pruned };
	// [AI - END]
}

async function syncFolders(db: DB): Promise<number> {
	let page = 1;
	let written = 0;
	for (;;) {
		const res = await hevy.listRoutineFolders(page, hevy.MAX_PAGE, 120);
		const ins = db.prepare(
			`INSERT INTO routine_folders (id, idx, title, updated_at, created_at, synced_at)
			 VALUES (@id, @idx, @title, @updated_at, @created_at, @synced_at)
			 ON CONFLICT(id) DO UPDATE SET title = excluded.title, idx = excluded.idx, synced_at = excluded.synced_at`
		);
		for (const f of res.routine_folders ?? []) {
			ins.run({
				id: f.id,
				idx: f.index,
				title: f.title,
				updated_at: f.updated_at,
				created_at: f.created_at,
				synced_at: new Date().toISOString()
			});
			written += 1;
		}
		if (page >= res.page_count) break;
		page += 1;
	}
	return written;
}

async function syncMeasurements(db: DB): Promise<number> {
	let page = 1;
	let written = 0;
	for (;;) {
		const res = await hevy.listBodyMeasurements(page, hevy.MAX_PAGE, 120);
		const ins = db.prepare(
			`INSERT INTO body_measurements (date, payload, synced_at)
			 VALUES (@date, @payload, @synced_at)
			 ON CONFLICT(date) DO UPDATE SET payload = excluded.payload, synced_at = excluded.synced_at`
		);
		for (const m of res.body_measurements ?? []) {
			ins.run({
				date: m.date,
				payload: JSON.stringify(m),
				synced_at: new Date().toISOString()
			});
			written += 1;
		}
		if (page >= res.page_count) break;
		page += 1;
	}
	return written;
}

async function applyEvents(db: DB, tz: string, since: string, onStage: (detail: string) => void) {
	let page = 1;
	let written = 0;
	let deleted = 0;
	let sets = 0;
	let maxUpdated = since;
	for (;;) {
		const res = await hevy.getWorkoutEvents(since, page, hevy.MAX_PAGE, 120);
		for (const ev of (res.events ?? []) as HevyWorkoutEvent[]) {
			if (ev.type === 'updated') {
				sets += upsertWorkout(db, ev.workout, tz).sets;
				written += 1;
				if (ev.workout.updated_at && ev.workout.updated_at > maxUpdated) maxUpdated = ev.workout.updated_at;
			} else if (ev.type === 'deleted') {
				db.prepare('DELETE FROM workouts WHERE id = ?').run(ev.id);
				deleted += 1;
			}
		}
		onStage(`${written} updated · ${deleted} deleted`);
		if (page >= res.page_count) break;
		page += 1;
	}
	return { written, deleted, sets, maxUpdated };
}

/**
 * Runs a sync. Concurrent calls are refused — a single mirror keeps state simple.
 */
export async function runSync(mode: 'full' | 'incremental' = 'full'): Promise<SyncReport> {
	const db = getDb();
	const tz = timezone();
	const startedAt = new Date().toISOString();

	if (syncProgress().running) throw new Error('A sync is already running.');

	writeProgress({
		running: true,
		mode,
		stage: mode === 'full' ? 'Full mirror' : 'Incremental',
		detail: 'connecting…',
		startedAt,
		lastError: null
	});

	const errors: string[] = [];
	let workoutsWritten = 0;
	let workoutsDeleted = 0;
	let setsWritten = 0;
	let templatesWritten = 0;
	let routinesWritten = 0;
	// [AI - BEGIN]
	let routinesPruned = 0;
	// [AI - END]
	let measurementsWritten = 0;
	const onStage = (detail: string) => writeProgress({ detail });

	try {
		const info = await hevy.getUserInfo();
		setMeta('user_id', info.data.id);
		setMeta('username', info.data.username);
		setMeta('display_name', info.data.name ?? info.data.username);
		setMeta('weight_unit', info.data.weight_unit ?? 'kg');
		writeProgress({ stage: mode === 'full' ? 'Workouts' : 'Changes', detail: '' });

		if (mode === 'full') {
			const w = await syncWorkoutsFull(db, tz, onStage);
			workoutsWritten = w.written;
			setsWritten = w.sets;

			writeProgress({ stage: 'Exercise library', detail: '' });
			templatesWritten = await syncTemplates(db, onStage);

			writeProgress({ stage: 'Routines', detail: '' });
			// [AI - BEGIN]
			const routines = await syncRoutines(db, onStage);
			routinesWritten = routines.written;
			routinesPruned = routines.pruned;
			// [AI - END]

			writeProgress({ stage: 'Folders', detail: '' });
			await syncFolders(db);

			writeProgress({ stage: 'Body measurements', detail: '' });
			measurementsWritten = await syncMeasurements(db);

			setMeta('last_full_sync_at', new Date().toISOString());
			setMeta('event_cursor', new Date().toISOString());
		} else {
			// Re-query a few minutes back so clock skew can't drop an edit.
			const cursor = getMeta('event_cursor') ?? '1970-01-01T00:00:00Z';
			const since = new Date(Date.parse(cursor) - 5 * 60 * 1000).toISOString();
			const ev = await applyEvents(db, tz, since, onStage);
			workoutsWritten = ev.written;
			workoutsDeleted = ev.deleted;
			setsWritten = ev.sets;
			setMeta('event_cursor', ev.maxUpdated > since ? ev.maxUpdated : new Date().toISOString());
		}
	} catch (err) {
		errors.push(err instanceof Error ? err.message : String(err));
		writeProgress({ lastError: errors[0] });
	}

	const finishedAt = new Date().toISOString();
	const report: SyncReport = {
		mode,
		workoutsWritten,
		workoutsDeleted,
		setsWritten,
		templatesWritten,
		routinesWritten,
		// [AI - BEGIN]
		routinesPruned,
		// [AI - END]
		measurementsWritten,
		startedAt,
		finishedAt,
		durationMs: Date.parse(finishedAt) - Date.parse(startedAt),
		errors
	};
	writeProgress({
		running: false,
		stage: errors.length ? 'Failed' : 'Done',
		detail: errors.length ? errors[0] : `${workoutsWritten} workouts · ${setsWritten} sets`,
		lastReport: report,
		lastError: errors.length ? errors[0] : null
	});
	setMeta('last_sync_at', finishedAt);
	return report;
}

export function syncProgress(): SyncProgress {
	// [AI - BEGIN]
	// A run killed by a crash or a stopped process leaves running:true in meta forever,
	// so every later POST /api/sync answers 409 and the header spins. A run older than
	// STALE_SYNC_MS cannot be alive — reclaim the lock instead of reporting it.
	const p = readProgress();
	if (!isStaleRun(p)) return p;
	return writeProgress({
		running: false,
		stage: 'Interrupted',
		detail: 'sync did not finish',
		lastError: p.lastError ?? 'The previous sync was interrupted. Run Update again.'
	});
	// [AI - END]
}
