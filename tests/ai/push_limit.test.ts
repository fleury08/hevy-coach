// [AI - BEGIN]
// QOL quick win #5: the push pre-checks Hevy's free-plan routine limit (4, program-folder
// routines don't count) and fails with an actionable 409 instead of a raw 403 from POST.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, setSetting } from '../../src/lib/server/db.js';
import { upsertTemplate } from '../../src/lib/server/sync.js';
import { createDraft, pushDraftToHevy, routineLimitStatus } from '../../src/lib/server/drafts.js';
import { HevyError } from '../../src/lib/server/hevy.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevylimit-'), 'test.db');
	const db = getDb();
	upsertTemplate(db, { id: 'A1', title: 'Bench Press (Barbell)', primary_muscle_group: 'chest' });
	setSetting('hevy_api_key', 'test-hevy-key');
});

afterAll(() => closeDb());
afterEach(() => vi.unstubAllGlobals());

function stubHevy(opts: { isPro: boolean; routines: Array<Record<string, unknown>> }) {
	const posts: unknown[] = [];
	vi.stubGlobal('fetch', async (input: unknown, init: any) => {
		const url = String(input);
		const method = init?.method ?? 'GET';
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
						is_pro: opts.isPro
					}
				},
				200
			);
		if (url.includes('/v1/routines') && method === 'GET')
			return json({ page: 1, page_count: 1, routines: opts.routines }, 200);
		if (url.includes('/v1/routines') && method === 'POST') {
			posts.push(JSON.parse(init.body as string));
			return json({ routine: { id: 'r-new', title: 'New' } }, 201);
		}
		throw new Error('unexpected call ' + url);
	});
	return posts;
}

function newPendingDraft(title: string): string {
	return createDraft(
		{ title, exercises: [{ exercise_template_id: 'A1', sets: [{ weight_kg: 80, reps: 8 }] }] },
		null
	).draft!.id;
}

const folderless = (n: number) =>
	Array.from({ length: n }, (_, i) => ({ id: `r-${i}`, title: `Routine ${i}`, folder_id: null }));

describe('routineLimitStatus', () => {
	it('skips counting entirely for pro accounts', async () => {
		stubHevy({ isPro: true, routines: [] });
		expect(await routineLimitStatus()).toEqual({ isPro: true, count: 0, limit: null });
	});

	it('counts only routines outside program folders on free plans', async () => {
		stubHevy({
			isPro: false,
			routines: [...folderless(2), { id: 'r-p1', title: 'In program', folder_id: 7 }]
		});
		expect(await routineLimitStatus()).toEqual({ isPro: false, count: 2, limit: 4 });
	});
});

describe('pushDraftToHevy limit pre-check', () => {
	it('refuses with a 409 routine-limit before any POST when the free plan is full', async () => {
		stubHevy({ isPro: false, routines: folderless(4) });
		const id = newPendingDraft('Fifth routine');
		const err = await pushDraftToHevy(id).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(HevyError);
		expect((err as HevyError).status).toBe(409);
		expect((err as HevyError).code).toBe('routine-limit');
		expect((err as HevyError).message).toContain('Delete one in the Hevy app');
		// draft stays pending and nothing was posted
		expect(getDb().prepare('SELECT status FROM routine_drafts WHERE id = ?').get(id)).toEqual({
			status: 'pending'
		});
	});

	it('allows the push when the 4 routines all live inside program folders', async () => {
		const posts = stubHevy({
			isPro: false,
			routines: [1, 2, 3, 4].map((i) => ({ id: `r-p${i}`, title: `Program ${i}`, folder_id: 9 }))
		});
		const id = newPendingDraft('Allowed');
		const result = await pushDraftToHevy(id);
		expect(result.routineId).toBe('r-new');
		expect(posts).toHaveLength(1);
	});

	it('allows the push on a pro account without listing routines', async () => {
		const posts = stubHevy({ isPro: true, routines: folderless(9) });
		const id = newPendingDraft('Pro push');
		await pushDraftToHevy(id);
		expect(posts).toHaveLength(1);
	});
});
// [AI - END]
