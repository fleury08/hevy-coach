// [AI - BEGIN]
// HTTP shape of the draft endpoints: hide/unhide (PATCH), remove (DELETE), discard (POST).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb } from '../src/lib/server/db.js';
import { upsertTemplate } from '../src/lib/server/sync.js';
import { createDraft, listDrafts } from '../src/lib/server/drafts.js';
import { DELETE, GET, PATCH } from '../src/routes/api/drafts/[id]/+server.js';
import { POST as discard } from '../src/routes/api/drafts/[id]/discard/+server.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevydraftapi-'), 'test.db');
	const db = getDb();
	upsertTemplate(db, { id: 'A1', title: 'Bench Press (Barbell)', primary_muscle_group: 'chest' });
});

afterAll(() => closeDb());

function newDraft(title: string): string {
	return createDraft(
		{ title, exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 80, reps: 8 }] }] },
		null
	).draft!.id;
}

const patch = (id: string, body: unknown) =>
	PATCH({
		params: { id },
		request: new Request('http://local/api/drafts/' + id, {
			method: 'PATCH',
			body: typeof body === 'string' ? body : JSON.stringify(body),
			headers: { 'content-type': 'application/json' }
		})
	});

describe('PATCH /api/drafts/[id]', () => {
	it('hides a draft and shows it again', async () => {
		const id = newDraft('Hide me');
		expect((await GET({ params: { id } })).ok).toBe(true);

		const hidden = await patch(id, { hidden: true });
		expect(hidden.status).toBe(200);
		expect((await hidden.json()).draft.hidden).toBe(true);
		expect(listDrafts(50).some((d) => d.id === id)).toBe(false);
		expect(listDrafts({ limit: 50, visibility: 'hidden' }).some((d) => d.id === id)).toBe(true);

		const shown = await patch(id, { hidden: false });
		expect((await shown.json()).draft.hidden).toBe(false);
		expect(listDrafts(50).some((d) => d.id === id)).toBe(true);
	});

	it('rejects a body without a boolean and an unknown id', async () => {
		expect((await patch(newDraft('X'), {})).status).toBe(400);
		expect((await patch(newDraft('Y'), { hidden: 'yes' })).status).toBe(400);
		expect((await patch(newDraft('Z'), { hidden: 1 })).status).toBe(400);
		expect((await patch(newDraft('W'), 'not json')).status).toBe(400);
		expect((await patch('missing', { hidden: true })).status).toBe(404);
	});
});

describe('DELETE /api/drafts/[id]', () => {
	it('erases the draft, pushed or not', async () => {
		const id = newDraft('Delete me');
		expect((await DELETE({ params: { id } })).status).toBe(200);
		expect((await GET({ params: { id } })).status).toBe(404);
		expect((await DELETE({ params: { id } })).status).toBe(404);

		getDb()
			.prepare(
				`INSERT INTO routine_drafts (id, title, payload, status, hevy_routine_id, created_at, pushed_at)
				 VALUES ('pushed-1', 'Saved', '{"title":"Saved","exercises":[{"exercise_template_id":"A1","sets":[{"reps":8}]}]}',
				 'pushed', 'routine-1', ?, ?)`
			)
			.run(new Date().toISOString(), new Date().toISOString());
		expect((await DELETE({ params: { id: 'pushed-1' } })).status).toBe(200);
		expect(listDrafts(50).some((d) => d.id === 'pushed-1')).toBe(false);
	});
});

describe('POST /api/drafts/[id]/discard', () => {
	it('discards a pending draft and keeps it in the history', async () => {
		const id = newDraft('Reject me');
		const res = await discard({ params: { id } });
		expect(res.status).toBe(200);
		expect((await res.json()).draft.status).toBe('discarded');
		expect(listDrafts(50).some((d) => d.id === id)).toBe(true);
	});

	it('refuses to discard a pushed draft and answers 404 for a missing one', async () => {
		getDb()
			.prepare(
				`INSERT INTO routine_drafts (id, title, payload, status, hevy_routine_id, created_at, pushed_at)
				 VALUES ('pushed-2', 'Saved', '{"title":"Saved","exercises":[{"exercise_template_id":"A1","sets":[{"reps":8}]}]}',
				 'pushed', 'routine-2', ?, ?)`
			)
			.run(new Date().toISOString(), new Date().toISOString());
		expect((await discard({ params: { id: 'pushed-2' } })).status).toBe(409);
		expect((await discard({ params: { id: 'ghost' } })).status).toBe(404);
	});
});
// [AI - END]
