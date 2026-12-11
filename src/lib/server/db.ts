// [AI ASSISTED CODE]
// Local mirror of the Hevy account. This DB is the "memory" the LLM reads:
// Hevy is the source of truth, we cache it here so analytics and prompt building
// are fast and work offline.
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { readEnv } from './env.js';

export const SCHEMA_VERSION = 3;

export type DB = Database.Database;

let instance: DB | null = null;

export function dbPath(): string {
	const raw = readEnv('HEVY_DB_PATH') ?? 'data/hevy.db';
	const abs = resolve(process.cwd(), raw);
	mkdirSync(dirname(abs), { recursive: true });
	return abs;
}

const DDL = `
CREATE TABLE IF NOT EXISTS meta (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);

-- Server-side secrets/preferences. Never sent to the browser in full.
CREATE TABLE IF NOT EXISTS settings (
	key   TEXT PRIMARY KEY,
	value TEXT
);

CREATE TABLE IF NOT EXISTS exercise_templates (
	id                      TEXT PRIMARY KEY,
	title                   TEXT NOT NULL,
	type                    TEXT,
	primary_muscle_group    TEXT,
	secondary_muscle_groups TEXT NOT NULL DEFAULT '[]',
	equipment               TEXT,
	is_custom               INTEGER NOT NULL DEFAULT 0,
	thumbnail_url           TEXT,
	synced_at               TEXT
);
CREATE INDEX IF NOT EXISTS idx_tpl_title ON exercise_templates (title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_tpl_muscle ON exercise_templates (primary_muscle_group);

CREATE TABLE IF NOT EXISTS workouts (
	id               TEXT PRIMARY KEY,
	title            TEXT NOT NULL,
	routine_id       TEXT,
	description      TEXT,
	start_time       TEXT NOT NULL,
	start_date       TEXT NOT NULL,
	end_time         TEXT,
	updated_at       TEXT,
	created_at       TEXT,
	duration_seconds INTEGER,
	total_sets       INTEGER NOT NULL DEFAULT 0, -- includes warmups
	working_sets     INTEGER NOT NULL DEFAULT 0, -- excludes warmups
	total_reps       INTEGER NOT NULL DEFAULT 0, -- working sets only
	total_tonnage    REAL NOT NULL DEFAULT 0,    -- working sets only (kg * reps)
	rpe_avg          REAL,
	synced_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_workouts_start ON workouts (start_time DESC);
CREATE INDEX IF NOT EXISTS idx_workouts_date ON workouts (start_date DESC);

CREATE TABLE IF NOT EXISTS workout_exercises (
	id                   INTEGER PRIMARY KEY AUTOINCREMENT,
	workout_id           TEXT NOT NULL REFERENCES workouts (id) ON DELETE CASCADE,
	pos                  INTEGER NOT NULL,
	title                TEXT NOT NULL,
	exercise_template_id TEXT NOT NULL,
	superset_id          INTEGER,
	notes                TEXT
);
CREATE INDEX IF NOT EXISTS idx_we_workout ON workout_exercises (workout_id);
CREATE INDEX IF NOT EXISTS idx_we_tpl ON workout_exercises (exercise_template_id);

CREATE TABLE IF NOT EXISTS workout_sets (
	id                   INTEGER PRIMARY KEY AUTOINCREMENT,
	workout_id           TEXT NOT NULL REFERENCES workouts (id) ON DELETE CASCADE,
	exercise_pos         INTEGER NOT NULL,
	exercise_template_id TEXT NOT NULL,
	exercise_title       TEXT NOT NULL,
	set_index            INTEGER NOT NULL,
	type                 TEXT NOT NULL,
	weight_kg            REAL,
	reps                 INTEGER,
	rpe                  REAL,
	distance_meters      REAL,
	duration_seconds     REAL,
	custom_metric        REAL,
	start_time           TEXT NOT NULL,
	start_date           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_tpl ON workout_sets (exercise_template_id, start_time DESC);
CREATE INDEX IF NOT EXISTS idx_ws_workout ON workout_sets (workout_id);
CREATE INDEX IF NOT EXISTS idx_ws_date ON workout_sets (start_date);

CREATE TABLE IF NOT EXISTS routines (
	id        TEXT PRIMARY KEY,
	title     TEXT NOT NULL,
	folder_id INTEGER,
	notes     TEXT,
	payload   TEXT NOT NULL,
	updated_at TEXT,
	created_at TEXT,
	synced_at TEXT,
	hidden    INTEGER NOT NULL DEFAULT 0 -- local-only: hidden from the In-Hevy list, stays in Hevy
);

CREATE TABLE IF NOT EXISTS routine_folders (
	id        INTEGER PRIMARY KEY,
	idx       INTEGER,
	title     TEXT NOT NULL,
	updated_at TEXT,
	created_at TEXT,
	synced_at TEXT
);

CREATE TABLE IF NOT EXISTS body_measurements (
	date      TEXT PRIMARY KEY,
	payload   TEXT NOT NULL,
	synced_at TEXT
);

CREATE TABLE IF NOT EXISTS coach_threads (
	id         TEXT PRIMARY KEY,
	title      TEXT NOT NULL,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	model      TEXT
);

CREATE TABLE IF NOT EXISTS coach_messages (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	thread_id  TEXT NOT NULL REFERENCES coach_threads (id) ON DELETE CASCADE,
	role       TEXT NOT NULL,
	content    TEXT,
	tool_name  TEXT,
	tool_args  TEXT,
	created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_thread ON coach_messages (thread_id, id);

-- AI-authored routine the user can review before pushing to Hevy.
CREATE TABLE IF NOT EXISTS routine_drafts (
	id              TEXT PRIMARY KEY,
	thread_id       TEXT,
	title           TEXT NOT NULL,
	payload         TEXT NOT NULL,
	rationale       TEXT,
	status          TEXT NOT NULL DEFAULT 'pending',
	hevy_routine_id TEXT,
	hidden          INTEGER NOT NULL DEFAULT 0, -- kept for history, hidden from the UI lists
	created_at      TEXT NOT NULL,
	pushed_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_drafts_status ON routine_drafts (status, created_at DESC);
`;

// [AI - BEGIN]
// DDL only runs `CREATE TABLE IF NOT EXISTS`, so columns added later have to be ALTERed into
// databases that already exist. Each migration is a no-op once the column is there.
const MIGRATIONS: Array<{ version: number; apply: (db: DB) => void }> = [
	{
		version: 2,
		apply: (db) => {
			const columns = new Set(
				(db.prepare('PRAGMA table_info(routine_drafts)').all() as Array<{ name: string }>).map(
					(c) => c.name
				)
			);
			if (!columns.has('hidden')) {
				db.exec(`ALTER TABLE routine_drafts ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
			}
		}
	},
	{
		version: 3,
		apply: (db) => {
			const columns = new Set(
				(db.prepare('PRAGMA table_info(routines)').all() as Array<{ name: string }>).map((c) => c.name)
			);
			if (!columns.has('hidden')) {
				db.exec(`ALTER TABLE routines ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
			}
		}
	}
];
// [AI - END]

export function getDb(): DB {
	if (instance) return instance;
	const db = new Database(dbPath());
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	db.exec(DDL);
	const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as
		| { value: string }
		| undefined;
	const stored = Number(row?.value ?? 0) || 0;

	// [AI - BEGIN]
	for (const migration of MIGRATIONS) {
		if (stored < migration.version) migration.apply(db);
	}
	// [AI - END]

	if (stored !== SCHEMA_VERSION) {
		db.prepare(
			'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
		).run('schema_version', String(SCHEMA_VERSION));
	}
	instance = db;
	return db;
}

/** Close the connection (used by tests and the CLI). */
export function closeDb(): void {
	if (instance) {
		instance.close();
		instance = null;
	}
}

// ---------- meta / settings helpers ----------

export function getMeta(key: string): string | undefined {
	const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as
		| { value: string }
		| undefined;
	return row?.value;
}

export function setMeta(key: string, value: string): void {
	getDb()
		.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
		.run(key, value);
}

export function getSetting(key: string): string | undefined {
	const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
		| { value: string | null }
		| undefined;
	return row?.value ?? undefined;
}

export function setSetting(key: string, value: string | null): void {
	getDb()
		.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
		.run(key, value);
}

export function deleteSetting(key: string): void {
	getDb().prepare('DELETE FROM settings WHERE key = ?').run(key);
}
