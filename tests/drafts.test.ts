// [AI ASSISTED CODE]
import { afterEach, afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, setSetting } from '../src/lib/server/db.js';
import { upsertTemplate } from '../src/lib/server/sync.js';
import {
	createDraft,
	discardDraft,
	getDraft,
	listDrafts,
	pushDraftToHevy,
	validateDraft
} from '../src/lib/server/drafts.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevydrafts-'), 'test.db');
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

describe('push to Hevy', () => {
	/** Captures the outbound request instead of touching the real account. */
	function stubHevy(routineId: string) {
		const calls: Array<{ url: string; method: string; headers: Record<string, string>; body: unknown }> = [];
		vi.stubGlobal('fetch', async (input: unknown, init: any) => {
			calls.push({
				url: String(input),
				method: init?.method ?? 'GET',
				headers: (init?.headers ?? {}) as Record<string, string>,
				body: init?.body ? JSON.parse(init.body as string) : undefined
			});
			return new Response(JSON.stringify({ routine: { id: routineId, title: 'Push A' } }), {
				status: 201,
				headers: { 'content-type': 'application/json' }
			});
		});
		return calls;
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
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe('https://api.hevyapp.com/v1/routines');
		expect(calls[0].method).toBe('POST');
		expect(calls[0].headers['api-key']).toBe('test-hevy-key');

		const body = calls[0].body as Record<string, any>;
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
