// [AI - BEGIN]
// QOL quick win #6: locally hiding mirrored routines + pruning routines that a full
// sync no longer sees upstream (deleted in the Hevy app).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb } from '../../src/lib/server/db.js';
import { mirroredRoutines, setRoutineHidden } from '../../src/lib/server/routines.js';
import { pruneRoutinesNotSeen } from '../../src/lib/server/sync.js';
import { PATCH } from '../../src/routes/api/routines/[id]/+server.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevyroutines-'), 'test.db');
	const db = getDb();
	const ins = db.prepare(
		`INSERT INTO routines (id, title, folder_id, notes, payload, updated_at, created_at, synced_at, hidden)
		 VALUES (?, ?, NULL, NULL, ?, '2026-12-01T00:00:00Z', '2026-11-01T00:00:00Z', ?, 0)`
	);
	ins.run('r-1', 'Push A', '{"exercises":[{"title":"Bench","sets":[{"weight_kg":80,"reps":8}]}]}', '2026-12-01T00:00:00Z');
	ins.run('r-2', 'Legs B', '{"exercises":[]}', '2026-12-02T00:00:00Z');
});

afterAll(() => closeDb());

describe('mirroredRoutines visibility', () => {
	it('lists only visible routines by default', () => {
		expect(mirroredRoutines(60).map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
		expect(mirroredRoutines(60, 'hidden')).toEqual([]);
	});

	it('hides and unhides a routine without touching anything else', () => {
		const hidden = setRoutineHidden('r-1', true);
		expect(hidden?.hidden).toBe(true);
		expect(mirroredRoutines(60).map((r) => r.id)).toEqual(['r-2']);
		expect(mirroredRoutines(60, 'hidden').map((r) => r.id)).toEqual(['r-1']);
		// payload parsing still works on the hidden row
		expect(hidden?.exerciseCount).toBe(1);
		expect(hidden?.setCount).toBe(1);

		expect(setRoutineHidden('r-1', false)?.hidden).toBe(false);
		expect(mirroredRoutines(60).map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
	});

	it('returns null for an unknown routine', () => {
		expect(setRoutineHidden('ghost', true)).toBeNull();
	});
});

describe('PATCH /api/routines/[id]', () => {
	const patch = (id: string, body: unknown) =>
		PATCH({
			params: { id },
			request: new Request('http://local/api/routines/' + id, {
				method: 'PATCH',
				body: JSON.stringify(body),
				headers: { 'content-type': 'application/json' }
			})
		});

	it('hides and shows a mirrored routine through the endpoint', async () => {
		const res = await patch('r-2', { hidden: true });
		expect(res.status).toBe(200);
		expect((await res.json()).routine.hidden).toBe(true);
		expect(mirroredRoutines(60).map((r) => r.id)).toEqual(['r-1']);

		const back = await patch('r-2', { hidden: false });
		expect((await back.json()).routine.hidden).toBe(false);
		expect(mirroredRoutines(60).map((r) => r.id).sort()).toEqual(['r-1', 'r-2']);
	});

	it('rejects a non-boolean body and an unknown id', async () => {
		expect((await patch('r-1', {})).status).toBe(400);
		expect((await patch('r-1', { hidden: 1 })).status).toBe(400);
		expect((await patch('ghost', { hidden: true })).status).toBe(404);
	});
});

describe('pruneRoutinesNotSeen', () => {
	it('deletes only rows the current full sync did not see', () => {
		const db = getDb();
		const syncStart = new Date().toISOString();
		// the fixtures were all "seen" by this sync run
		db.prepare('UPDATE routines SET synced_at = ?').run(syncStart);
		// one row absent upstream (deleted in the Hevy app), one with a null cursor
		db.prepare(
			`INSERT INTO routines (id, title, payload, synced_at) VALUES ('r-gone', 'Deleted upstream', '{}', ?)`
		).run('2026-11-01T00:00:00Z');
		db.prepare(
			`INSERT INTO routines (id, title, payload, synced_at) VALUES ('r-null', 'No cursor', '{}', NULL)`
		).run();

		const pruned = pruneRoutinesNotSeen(db, syncStart);
		expect(pruned).toBe(2);
		const ids = mirroredRoutines(100).map((r) => r.id);
		expect(ids).toContain('r-1');
		expect(ids).toContain('r-2');
		expect(ids).not.toContain('r-gone');
		expect(ids).not.toContain('r-null');
	});
});
// [AI - END]
