// [AI - BEGIN]
// QOL quick win #10: mirror export — JSON backup and set-level CSV, without secrets.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, setMeta, setSetting } from '../../src/lib/server/db.js';
import {
	exportCounts,
	exportableSettings,
	mirrorExportCSV,
	mirrorExportJSON
} from '../../src/lib/server/export.js';
import { GET } from '../../src/routes/api/export/+server.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevyexport-'), 'test.db');
	const db = getDb();

	setMeta('username', 'jaroslav');
	setMeta('display_name', 'Jaroslav');
	setMeta('weight_unit', 'kg');
	setMeta('last_sync_at', '2026-12-11T08:00:00Z');
	setSetting('hevy_api_key', 'secret-hevy-key');
	setSetting('llm_api_key', 'secret-llm-key');
	setSetting('llm_model', 'gpt-4o-mini');
	setSetting('timezone', 'Europe/Prague');
	setSetting('theme', 'light');

	db.prepare(
		`INSERT INTO exercise_templates (id, title, type, primary_muscle_group, secondary_muscle_groups, is_custom)
		 VALUES ('t-1', 'Barbell Bench Press', 'free_weight', 'chest', '["triceps","front_delts"]', 0)`
	).run();

	db.prepare(
		`INSERT INTO workouts (id, title, description, start_time, start_date, duration_seconds, total_sets, working_sets, total_reps, total_tonnage, rpe_avg)
		 VALUES ('w-1', 'Push, A "big" day', 'bench + dips', '2026-12-01T17:00:00Z', '2026-12-01', 3600, 4, 3, 30, 6000, 8)
		`
	).run();
	db.prepare(
		`INSERT INTO workout_exercises (workout_id, pos, title, exercise_template_id, superset_id, notes)
		 VALUES ('w-1', 0, 'Barbell Bench Press', 't-1', NULL, 'two reps in reserve')`
	).run();
	const set = db.prepare(
		`INSERT INTO workout_sets (workout_id, exercise_pos, exercise_template_id, exercise_title, set_index, type,
		                                  weight_kg, reps, rpe, start_time, start_date)
		 VALUES (?, ?, 't-1', 'Barbell Bench Press', ?, ?, ?, ?, ?, '2026-12-01T17:10:00Z', '2026-12-01')`
	);
	set.run('w-1', 0, 0, 'warmup', 40, 10, null);
	set.run('w-1', 0, 1, 'normal', 100, 8, 8);
	set.run('w-1', 0, 2, 'normal', 100, 8, 9);

	db.prepare(
		`INSERT INTO routines (id, title, folder_id, notes, payload, updated_at, created_at, synced_at, hidden)
		 VALUES ('r-1', 'Push', NULL, NULL, '{"exercises":[{"title":"Bench","sets":[{"weight_kg":100,"reps":8}]}]}',
		         '2026-12-01T00:00:00Z', '2026-11-01T00:00:00Z', '2026-12-01T00:00:00Z', 0)`
	).run();
	db.prepare('INSERT INTO routine_folders (id, idx, title) VALUES (?, ?, ?)').run(3, 0, 'Program A');

	db.prepare(
		`INSERT INTO routine_drafts (id, thread_id, title, payload, rationale, status, hevy_routine_id, hidden, created_at, pushed_at)
		 VALUES ('d-1', 'th-1', 'Draft', '{"title":"Draft","exercises":[]}', 'because', 'pushed', 'r-1', 1,
		         '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z')`
	).run();

	db.prepare(
		`INSERT INTO coach_threads (id, title, created_at, updated_at, model)
		 VALUES ('th-1', 'Chest volume', '2026-12-02T00:00:00Z', '2026-12-02T00:10:00Z', 'gpt-4o-mini')`
	).run();
	db.prepare(
		`INSERT INTO coach_messages (thread_id, role, content, tool_name, tool_args, created_at)
		 VALUES ('th-1', 'user', 'how much chest?', NULL, NULL, '2026-12-02T00:00:00Z')`
	).run();
	db.prepare(
		`INSERT INTO coach_messages (thread_id, role, content, tool_name, tool_args, created_at)
		 VALUES ('th-1', 'assistant', '12 sets', 'muscle_balance', '{"weeks":4}', '2026-12-02T00:10:00Z')`
	).run();

	db.prepare(
		`INSERT INTO body_measurements (date, payload, synced_at)
		 VALUES ('2026-12-01', '{"weight_kg":82.4}', '2026-12-01T00:00:00Z')`
	).run();
});

afterAll(() => closeDb());

const get = (query: string) => GET({ url: new URL(`http://local/api/export${query}`) });

describe('exportableSettings', () => {
	it('keeps preferences and drops credentials', () => {
		const settings = exportableSettings();
		expect(settings.llm_model).toBe('gpt-4o-mini');
		expect(settings.timezone).toBe('Europe/Prague');
		expect(settings.theme).toBe('light');
		expect(settings.hevy_api_key).toBeUndefined();
		expect(settings.llm_api_key).toBeUndefined();
	});
});

describe('mirrorExportJSON', () => {
	it('counts every table', () => {
		const counts = exportCounts();
		expect(counts).toEqual({
			workouts: 1,
			sets: 3,
			exercises: 1,
			routines: 1,
			drafts: 1,
			threads: 1,
			measurements: 1
		});
	});

	it('nests exercises and sets inside the session', () => {
		const dump = mirrorExportJSON();
		expect(dump.app).toBe('hevy-coach');
		expect(dump.account.username).toBe('jaroslav');
		expect(dump.workouts).toHaveLength(1);
		const w = dump.workouts[0] as Record<string, unknown>;
		expect(w.id).toBe('w-1');
		expect(w.exercises).toHaveLength(1);
		expect((w.sets as unknown[]).length).toBe(3);
	});

	it('parses routine and draft payloads into objects', () => {
		const dump = mirrorExportJSON();
		const routine = dump.routines[0] as { payload: { exercises: unknown[] } };
		expect(routine.payload.exercises).toHaveLength(1);
		const draft = dump.drafts[0] as { payload: { title: string }; hidden: boolean };
		expect(draft.payload.title).toBe('Draft');
		expect(draft.hidden).toBe(true); // hidden rows are exported, just flagged
	});

	it('includes the coach thread with its messages', () => {
		const thread = mirrorExportJSON().coach_threads[0] as { messages: Array<{ role: string }> };
		expect(thread.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
	});

	it('never serialises an API key, anywhere in the document', () => {
		const text = JSON.stringify(mirrorExportJSON());
		expect(text).not.toContain('secret-hevy-key');
		expect(text).not.toContain('secret-llm-key');
	});
});

describe('mirrorExportCSV', () => {
	it('has a header row and one row per set', () => {
		const lines = mirrorExportCSV().trim().split('\n');
		expect(lines[0]).toBe(
			'workout_id,workout_title,start_date,start_time,exercise_pos,exercise_title,exercise_template_id,set_index,set_type,weight_kg,reps,rpe,distance_meters,duration_seconds'
		);
		expect(lines).toHaveLength(4);
		expect(lines[1]).toContain('"warmup"');
		expect(lines[1]).toContain('"40"');
	});

	it('quotes titles containing commas and double quotes', () => {
		const first = mirrorExportCSV().trim().split('\n')[1];
		expect(first).toContain('"Push, A ""big"" day"');
	});
});

describe('GET /api/export', () => {
	it('defaults to JSON and offers it as a download', async () => {
		const res = await get('');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toContain('application/json');
		expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="hevy-mirror-\d{4}-\d{2}-\d{2}\.json"$/);
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect((await res.json()).counts.workouts).toBe(1);
	});

	it('serves CSV when asked', async () => {
		const res = await get('?format=csv');
		expect(res.headers.get('content-type')).toContain('text/csv');
		expect(res.headers.get('content-disposition')).toContain('.csv"');
		expect((await res.text()).split('\n')[0]).toContain('workout_id');
	});

	it('rejects an unknown format', async () => {
		const res = await get('?format=xlsx');
		expect(res.status).toBe(400);
		expect((await res.json()).code).toBe('bad_request');
	});
});
// [AI - END]
