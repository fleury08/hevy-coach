// [AI - BEGIN]
// QOL quick win #10: dump the mirror so you can back it up independently of Hevy.
// JSON keeps everything (sessions with their sets, routines, drafts, coach threads,
// measurements, non-secret settings); CSV is the flat set-level table, which is what a
// spreadsheet or a script wants.
import { getDb, getMeta } from './db.js';
import { timezone } from './config.js';

/** Settings that hold credentials. They are never part of an export, in any format. */
export const SECRET_SETTINGS = ['hevy_api_key', 'llm_api_key'];

export interface ExportCounts {
	workouts: number;
	sets: number;
	exercises: number;
	routines: number;
	drafts: number;
	threads: number;
	measurements: number;
}

export interface MirrorExport {
	generated_at: string;
	timezone: string;
	app: 'hevy-coach';
	account: Record<string, string | null>;
	counts: ExportCounts;
	settings: Record<string, string | null>;
	workouts: Array<Record<string, unknown>>;
	routines: Array<Record<string, unknown>>;
	routine_folders: Array<Record<string, unknown>>;
	drafts: Array<Record<string, unknown>>;
	coach_threads: Array<Record<string, unknown>>;
	body_measurements: Array<Record<string, unknown>>;
	exercise_templates: Array<Record<string, unknown>>;
}

function count(sql: string): number {
	const row = getDb().prepare(sql).get() as { n: number } | undefined;
	return row?.n ?? 0;
}

/** Malformed JSON blobs are kept as text rather than dropped. */
function safeParse(value: string | null): unknown {
	if (value === null) return null;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

/** Settings minus anything that could hand out a credential. */
export function exportableSettings(): Record<string, string | null> {
	const rows = getDb().prepare('SELECT key, value FROM settings ORDER BY key').all() as Array<{
		key: string;
		value: string | null;
	}>;
	const out: Record<string, string | null> = {};
	for (const row of rows) {
		if (SECRET_SETTINGS.includes(row.key)) continue;
		out[row.key] = row.value;
	}
	// A preference that was never saved still matters to a restore, so record the shape.
	for (const key of ['timezone', 'llm_base_url', 'llm_model', 'theme', 'coach_prompt']) {
		if (!(key in out)) out[key] = null;
	}
	return out;
}

export function exportCounts(): ExportCounts {
	return {
		workouts: count('SELECT COUNT(*) AS n FROM workouts'),
		sets: count('SELECT COUNT(*) AS n FROM workout_sets'),
		exercises: count('SELECT COUNT(*) AS n FROM exercise_templates'),
		routines: count('SELECT COUNT(*) AS n FROM routines'),
		drafts: count('SELECT COUNT(*) AS n FROM routine_drafts'),
		threads: count('SELECT COUNT(*) AS n FROM coach_threads'),
		measurements: count('SELECT COUNT(*) AS n FROM body_measurements')
	};
}

/** One workout with its exercises and sets nested, ordered exactly as Hevy logged them. */
export function workoutsNested(): Array<Record<string, unknown>> {
	const db = getDb();
	const workouts = db.prepare('SELECT * FROM workouts ORDER BY start_time DESC').all() as Array<
		Record<string, unknown> & { id: string }
	>;
	const exStmt = db.prepare(
		`SELECT pos, title, exercise_template_id, superset_id, notes
		 FROM workout_exercises WHERE workout_id = ? ORDER BY pos ASC`
	);
	const setStmt = db.prepare(
		`SELECT exercise_pos, exercise_template_id, exercise_title, set_index, type, weight_kg, reps, rpe,
		        distance_meters, duration_seconds, custom_metric, start_time, start_date
		 FROM workout_sets WHERE workout_id = ? ORDER BY exercise_pos ASC, set_index ASC`
	);
	return workouts.map((w) => ({ ...w, exercises: exStmt.all(w.id), sets: setStmt.all(w.id) }));
}

export function routinesFlat(): Array<Record<string, unknown>> {
	const rows = getDb()
		.prepare(
			`SELECT id, title, folder_id, notes, payload, updated_at, created_at, synced_at, hidden
			 FROM routines ORDER BY updated_at DESC`
		)
		.all() as Array<{
		id: string;
		title: string;
		folder_id: number | null;
		notes: string | null;
		payload: string;
		updated_at: string | null;
		created_at: string | null;
		synced_at: string | null;
		hidden: number;
	}>;
	return rows.map((r) => ({
		id: r.id,
		title: r.title,
		folder_id: r.folder_id,
		notes: r.notes,
		hidden: r.hidden === 1,
		updated_at: r.updated_at,
		created_at: r.created_at,
		synced_at: r.synced_at,
		// Hevy's routine JSON is stored verbatim; export it as an object, not a string.
		payload: safeParse(r.payload)
	}));
}

export function draftsFlat(): Array<Record<string, unknown>> {
	const rows = getDb()
		.prepare(
			`SELECT id, thread_id, title, payload, rationale, status, hevy_routine_id, hidden, created_at, pushed_at
			 FROM routine_drafts ORDER BY created_at DESC`
		)
		.all() as Array<{
		id: string;
		thread_id: string | null;
		title: string;
		payload: string;
		rationale: string | null;
		status: string;
		hevy_routine_id: string | null;
		hidden: number;
		created_at: string;
		pushed_at: string | null;
	}>;
	return rows.map((d) => ({ ...d, hidden: d.hidden === 1, payload: safeParse(d.payload) }));
}

export function threadsFlat(): Array<Record<string, unknown>> {
	const db = getDb();
	const threads = db
		.prepare('SELECT id, title, created_at, updated_at, model FROM coach_threads ORDER BY updated_at DESC')
		.all() as Array<{ id: string; title: string; created_at: string; updated_at: string; model: string | null }>;
	const msgStmt = db.prepare(
		`SELECT role, content, tool_name, tool_args, created_at
		 FROM coach_messages WHERE thread_id = ? ORDER BY id ASC`
	);
	return threads.map((t) => ({ ...t, messages: msgStmt.all(t.id) }));
}

/** Full mirror as one JSON document. */
export function mirrorExportJSON(): MirrorExport {
	const db = getDb();
	return {
		generated_at: new Date().toISOString(),
		timezone: timezone(),
		app: 'hevy-coach',
		account: {
			username: getMeta('username') ?? null,
			display_name: getMeta('display_name') ?? null,
			weight_unit: getMeta('weight_unit') ?? null,
			last_sync_at: getMeta('last_sync_at') ?? null
		},
		counts: exportCounts(),
		settings: exportableSettings(),
		workouts: workoutsNested(),
		routines: routinesFlat(),
		routine_folders: db
			.prepare('SELECT id, idx, title, updated_at, created_at, synced_at FROM routine_folders ORDER BY idx ASC')
			.all() as Array<Record<string, unknown>>,
		drafts: draftsFlat(),
		coach_threads: threadsFlat(),
		body_measurements: db
			.prepare('SELECT date, payload, synced_at FROM body_measurements ORDER BY date DESC')
			.all() as Array<Record<string, unknown>>,
		exercise_templates: db
			.prepare('SELECT * FROM exercise_templates ORDER BY title COLLATE NOCASE ASC')
			.all() as Array<Record<string, unknown>>
	};
}

export const CSV_COLUMNS = [
	'workout_id',
	'workout_title',
	'start_date',
	'start_time',
	'exercise_pos',
	'exercise_title',
	'exercise_template_id',
	'set_index',
	'set_type',
	'weight_kg',
	'reps',
	'rpe',
	'distance_meters',
	'duration_seconds'
] as const;

function csvCell(value: unknown): string {
	if (value === null || value === undefined) return '';
	const text = String(value).replace(/[\r\n]+/g, ' ');
	return `"${text.replace(/"/g, '""')}"`;
}

/** Flat set-level CSV — one row per logged set, warmups included and marked by `set_type`. */
export function mirrorExportCSV(): string {
	const rows = getDb().prepare(
		`SELECT s.workout_id, w.title AS workout_title, s.start_date, s.start_time,
		        s.exercise_pos, s.exercise_title, s.exercise_template_id, s.set_index, s.type AS set_type,
		        s.weight_kg, s.reps, s.rpe, s.distance_meters, s.duration_seconds
		 FROM workout_sets s
		 JOIN workouts w ON w.id = s.workout_id
		 ORDER BY s.start_time DESC, s.exercise_pos ASC, s.set_index ASC`
	).all() as Array<Record<string, unknown>>;

	const lines = [CSV_COLUMNS.join(',')];
	for (const row of rows) lines.push(CSV_COLUMNS.map((c) => csvCell(row[c])).join(','));
	return lines.join('\n') + '\n';
}
// [AI - END]
