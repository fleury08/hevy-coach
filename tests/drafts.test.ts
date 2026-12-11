// [AI ASSISTED CODE]
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, setSetting } from '../src/lib/server/db.js';
import { upsertTemplate } from '../src/lib/server/sync.js';
import {
	createDraft,
	deleteDraft,
	discardDraft,
	getDraft,
	listDrafts,
	pushDraftToHevy,
	setDraftHidden,
	validateDraft,
	type DraftRow
} from '../src/lib/server/drafts.js';

let dbFile = '';

// [AI - BEGIN]
/**
 * URL-aware Hevy API stub: /v1/user/info, GET /v1/routines and POST /v1/routines each get
 * a shaped response, so the push path (which now checks the plan limit first) works.
 */
function stubHevyApi(routineId: string, opts: { isPro?: boolean; routines?: unknown[] } = {}) {
	const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = [];
	vi.stubGlobal('fetch', async (input: unknown, init: any) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
		calls.push({
			url,
			method,
			headers: (init?.headers ?? {}) as Record<string, string>,
			body: init?.body ? JSON.parse(init.body as string) : undefined
		});
		const json = (data: unknown, status: number) =>
			new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
		if (url.includes('/v1/user/info'))
			return json(
				{
					data: {
						id: 'u1',
						username: 'tester',
						name: 'Tester',
						url: '',
						weight_unit: 'kg',
						distance_unit: 'kilometers',
						is_pro: opts.isPro ?? true
					}
				},
				200
			);
		if (url.includes('/v1/routines') && method === 'GET')
			return json({ page: 1, page_count: 1, routines: opts.routines ?? [] }, 200);
		return json({ routine: { id: routineId, title: 'Push A' } }, 201);
	});
	return calls;
}
// [AI - END]

beforeAll(() => {
	dbFile = join(mkdtempSync(tmpdir() + '/hevydrafts-'), 'test.db');
	process.env.HEVY_DB_PATH = dbFile;
	const db = getDb();
	upsertTemplate(db, { id: 'A1', title: 'Bench Press (Barbell)', primary_muscle_group: 'chest' });
	upsertTemplate(db, { id: 'A2', title: 'Face Pull', primary_muscle_group: 'shoulders' });
	setSetting('hevy_api_key', 'test-hevy-key');
});

afterAll(() => closeDb());
afterEach(() => vi.unstubAllGlobals());

describe('validateDraft', () => {
	it('accepts a well-formed routine', () => {
		expect(
			validateDraft({
				title: 'Push A',
				exercises: [
					{
						exercise_template_id: 'A1',
						sets: [{ weight_kg: 80, reps: 8 }, { weight_kg: 80, rep_range: { start: 8, end: 10 } }]
					}
				]
			})
		).toEqual([]);
	});

	it('rejects invented exercise template ids', () => {
		const issues = validateDraft({
			title: 'Push A',
			exercises: [{ exercise_template_id: 'MADE_UP', sets: [{ reps: 10 }] }]
		});
		expect(issues.length).toBe(1);
		expect(issues[0].message).toContain('search_exercises');
	});

	it('rejects sets with no reps, range, duration or distance', () => {
		const issues = validateDraft({
			title: 'Push A',
			exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 80 }] }]
		});
		expect(issues[0].message).toContain('every set needs');
	});

	it('rejects an empty routine', () => {
		expect(validateDraft({ title: '', exercises: [] }).length).toBe(2);
	});

	it('allows cardio-style sets that only carry duration', () => {
		expect(
			validateDraft({
				title: 'Conditioning',
				exercises: [{ exercise_template_id: 'A2', sets: [{ duration_seconds: 60 }] }]
			})
		).toEqual([]);
	});
});

describe('draft lifecycle', () => {
	it('stores a draft as pending and fills in missing titles', () => {
		const { draft, issues } = createDraft(
			{
				title: 'Push A',
				rationale: 'Chest is behind; add a set.',
				exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 82.5, reps: 8 }] }]
			},
			'thread-1'
		);
		expect(issues).toEqual([]);
		expect(draft?.status).toBe('pending');
		expect(draft?.payload.exercises[0].title).toBe('Bench Press (Barbell)');
		const id = draft?.id as string;
		expect(getDraft(id)?.rationale).toBe('Chest is behind; add a set.');
		expect(listDrafts(10).some((d) => d.id === id)).toBe(true);

		expect(discardDraft(id)).toBe(true);
		expect(getDraft(id)?.status).toBe('discarded');
	});

	it('does not create a draft when validation fails', () => {
		const { draft, issues } = createDraft(
			{ title: 'Bad', exercises: [{ exercise_template_id: 'NOPE', sets: [{ reps: 5 }] }] },
			null
		);
		expect(draft).toBeNull();
		expect(issues.length).toBeGreaterThan(0);
	});
});

// [AI - BEGIN]
describe('hide and remove', () => {
	function draft(title: string): DraftRow {
		return createDraft(
			{ title, exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 80, reps: 8 }] }] },
			null
		).draft as DraftRow;
	}

	it('tucks a draft out of the default list and back again', () => {
		const d = draft('Legs A');
		expect(d.hidden).toBe(false);

		expect(setDraftHidden(d.id, true)?.hidden).toBe(true);
		expect(listDrafts(50).some((x) => x.id === d.id)).toBe(false);
		expect(listDrafts({ limit: 50, visibility: 'hidden' }).some((x) => x.id === d.id)).toBe(true);

		expect(setDraftHidden(d.id, false)?.hidden).toBe(false);
		expect(listDrafts(50).some((x) => x.id === d.id)).toBe(true);
		expect(getDraft(d.id)?.status).toBe('pending');
	});

	it('keeps a hidden draft hidden across statuses', () => {
		const d = draft('Legs B');
		setDraftHidden(d.id, true);
		expect(discardDraft(d.id)).toBe(true);
		const stored = getDraft(d.id);
		expect(stored?.status).toBe('discarded');
		expect(stored?.hidden).toBe(true);
	});

	it('removes a draft for good, including one already pushed', async () => {
		const pushed = draft('Push C');
		stubHevyApi('routine-99');
		await pushDraftToHevy(pushed.id);
		vi.unstubAllGlobals();

		expect(deleteDraft(pushed.id)).toBe(true);
		expect(getDraft(pushed.id)).toBeNull();
		expect(listDrafts(50).some((x) => x.id === pushed.id)).toBe(false);
		expect(listDrafts({ limit: 50, visibility: 'hidden' }).some((x) => x.id === pushed.id)).toBe(false);
	});

	it('reports nothing changed for an unknown id', () => {
		expect(setDraftHidden('nope', true)).toBeNull();
		expect(deleteDraft('nope')).toBe(false);
	});
});
// [AI - END]

describe('push to Hevy', () => {
	/** Captures the outbound requests instead of touching the real account. */
	function stubHevy(routineId: string) {
		return stubHevyApi(routineId);
	}

	it('posts a spec-shaped routine and marks the draft pushed', async () => {
		const { draft } = createDraft(
			{
				title: 'Push A',
				rationale: 'Chest volume is slightly behind.',
				exercises: [
					{
						exercise_template_id: 'A1',
						rest_seconds: 150,
						sets: [
							{ type: 'warmup', weight_kg: 60, reps: 10 },
							{ weight_kg: 82.5, rep_range: { start: 8, end: 10 } }
						]
					},
					{ exercise_template_id: 'A2', sets: [{ reps: 15 }] }
				]
			},
			null
		);
		const calls = stubHevy('routine-42');
		const result = await pushDraftToHevy(draft!.id);

		expect(result).toEqual({ routineId: 'routine-42', title: 'Push A' });
		// [AI - BEGIN] the push now checks the plan limit first: user/info, then the POST
		expect(calls).toHaveLength(2);
		expect(calls[0].url).toBe('https://api.hevyapp.com/v1/user/info');
		expect(calls[1].url).toBe('https://api.hevyapp.com/v1/routines');
		expect(calls[1].method).toBe('POST');
		expect(calls[1].headers['api-key']).toBe('test-hevy-key');

		const body = calls[1].body as Record<string, any>;
		// [AI - END]
		expect(body.routine.title).toBe('Push A');
		expect(body.routine.folder_id).toBeNull();
		expect(body.routine.exercises).toHaveLength(2);
		expect(body.routine.exercises[0].sets[0]).toEqual({
			type: 'warmup',
			weight_kg: 60,
			reps: 10,
			rep_range: null,
			distance_meters: null,
			duration_seconds: null,
			custom_metric: null
		});
		expect(body.routine.exercises[0].sets[1].rep_range).toEqual({ start: 8, end: 10 });

		const stored = getDraft(draft!.id);
		expect(stored?.status).toBe('pushed');
		expect(stored?.hevy_routine_id).toBe('routine-42');
	});

	it('is idempotent — a pushed draft is not posted twice', async () => {
		const { draft } = createDraft(
			{ title: 'Push B', exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 80, reps: 8 }] }] },
			null
		);
		const first = stubHevy('routine-43');
		await pushDraftToHevy(draft!.id);
		vi.unstubAllGlobals();

		const second = stubHevy('unused');
		const again = await pushDraftToHevy(draft!.id);
		expect(again.routineId).toBe('routine-43');
		expect(second).toHaveLength(0);
	});

	it('refuses to send a draft that no longer validates', async () => {
		// Craft a row directly so the payload can carry an unknown exercise id.
		getDb()
			.prepare(
				`INSERT INTO routine_drafts (id, thread_id, title, rationale, payload, status, created_at)
				 VALUES ('bad-1', NULL, 'Broken', NULL, '{"title":"Broken","exercises":[{"exercise_template_id":"GHOST","sets":[{"reps":8}]}]}', 'pending', ?)`
			)
			.run(new Date().toISOString());
		await expect(pushDraftToHevy('bad-1')).rejects.toThrow(/invalid/i);
	});
});

// [AI - BEGIN]
describe('schema migration', () => {
	it('adds the hidden column to a database written before it existed', () => {
		const legacyPath = join(mkdtempSync(tmpdir() + '/hevylegacy-'), 'legacy.db');
		new Database(legacyPath).exec(`
			CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
			CREATE TABLE routine_drafts (
				id TEXT PRIMARY KEY, thread_id TEXT, title TEXT NOT NULL, payload TEXT NOT NULL,
				rationale TEXT, status TEXT NOT NULL DEFAULT 'pending', hevy_routine_id TEXT,
				created_at TEXT NOT NULL, pushed_at TEXT
			);
			-- pre-v3 routines table: no hidden column yet
			CREATE TABLE routines (
				id TEXT PRIMARY KEY, title TEXT NOT NULL, folder_id INTEGER, notes TEXT,
				payload TEXT NOT NULL, updated_at TEXT, created_at TEXT, synced_at TEXT
			);
			INSERT INTO routines (id, title, payload) VALUES ('r-old', 'Old routine', '{"exercises":[]}');
			INSERT INTO meta (key, value) VALUES ('schema_version', '1');
		`);

		// Re-open that file through getDb() so the real migration path runs.
		closeDb();
		process.env.HEVY_DB_PATH = legacyPath;
		try {
			const db = getDb();
			const columns = (db.prepare('PRAGMA table_info(routine_drafts)').all() as Array<{ name: string }>).map(
				(c) => c.name
			);
			expect(columns).toContain('hidden');
			expect(listDrafts(5)).toEqual([]);
			// [AI - BEGIN] schema v3 adds routines.hidden on top of the v2 draft migration,
			// and existing routine rows survive the ALTER
			const routineCols = (db.prepare('PRAGMA table_info(routines)').all() as Array<{ name: string }>).map(
				(c) => c.name
			);
			expect(routineCols).toContain('hidden');
			expect(
				(db.prepare(`SELECT id, hidden FROM routines WHERE id = 'r-old'`).get() as { hidden: number }).hidden
			).toBe(0);
			expect((db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as { value: string })
				.value).toBe('3');
			// [AI - END]
		} finally {
			closeDb();
			process.env.HEVY_DB_PATH = dbFile;
			getDb();
		}
	});
});
// [AI - END]
