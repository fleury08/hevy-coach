// [AI - BEGIN]
// Regression tests for the code-review fixes: the sync lock that never unlocks, query
// params that reached SQL as NaN, settings fields that answered 500 instead of 400,
// a DELETE that claimed success for a missing thread, and the stale-mirror day count.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb, setMeta } from '../../src/lib/server/db.js';
import { STALE_SYNC_MS, syncProgress } from '../../src/lib/server/sync.js';
import { buildMemoryPack } from '../../src/lib/server/memory.js';
import { intParam } from '../../src/lib/server/http.js';
import { GET as workoutsGET } from '../../src/routes/api/workouts/+server.js';
import { GET as analyticsGET } from '../../src/routes/api/analytics/+server.js';
import { PUT as settingsPUT } from '../../src/routes/api/settings/+server.js';
import { DELETE as threadDELETE } from '../../src/routes/api/coach/[threadId]/+server.js';

const put = (body: unknown) =>
	settingsPUT({
		request: new Request('http://local/api/settings', {
			method: 'PUT',
			body: JSON.stringify(body),
			headers: { 'content-type': 'application/json' }
		})
	});

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevyfixes-'), 'test.db');
	process.env.TZ = 'Europe/Prague';
	getDb();
});

afterAll(() => closeDb());

describe('sync lock recovery', () => {
	const progress = (startedAt: string | null) =>
		JSON.stringify({
			running: true,
			mode: 'full',
			stage: 'Exercise library',
			detail: '',
			startedAt,
			lastReport: null,
			lastError: null
		});

	it('reports a live sync as running', () => {
		setMeta('sync_progress', progress(new Date().toISOString()));
		expect(syncProgress().running).toBe(true);
	});

	it('reclaims a lock left behind by a dead run', () => {
		setMeta('sync_progress', progress(new Date(Date.now() - STALE_SYNC_MS - 60000).toISOString()));
		const p = syncProgress();
		expect(p.running).toBe(false);
		expect(p.lastError).toBeTruthy();
		// the recovery is persisted, so the next request sees the same thing
		expect(syncProgress().running).toBe(false);
	});

	it('treats an unparseable start time as dead', () => {
		setMeta('sync_progress', progress('not a date'));
		expect(syncProgress().running).toBe(false);
	});
});

describe('integer query params', () => {
	it('falls back instead of producing NaN', () => {
		const url = new URL('http://local/api/workouts?limit=abc&offset=&weeks=2.7');
		expect(intParam(url, 'limit', 20, 1, 200)).toBe(20);
		expect(intParam(url, 'offset', 0, 0, 100000)).toBe(0);
		expect(intParam(new URL('http://local/x?weeks=99'), 'weeks', 12, 2, 52)).toBe(52);
		expect(intParam(new URL('http://local/x?weeks=-5'), 'weeks', 12, 2, 52)).toBe(2);
	});

	it('answers 200 for a malformed page request', async () => {
		const res = await workoutsGET({ url: new URL('http://local/api/workouts?limit=abc&offset=x') });
		expect(res.status).toBe(200);
		expect((await res.json()).rows).toEqual([]);
	});

	it('answers 200 for a malformed analytics request', async () => {
		const res = await analyticsGET({ url: new URL('http://local/api/analytics?weeks=abc&balanceWeeks=%20') });
		expect(res.status).toBe(200);
		const body = await res.json();
		// falls back to the defaults: 12 weekly buckets, all zero on an empty mirror
		expect(body.weekly).toHaveLength(12);
		expect(Array.isArray(body.muscleBalance)).toBe(true);
	});
});

describe('PUT /api/settings', () => {
	it('rejects non-string fields with 400 instead of crashing', async () => {
		for (const body of [{ timezone: 123 }, { llmModel: { a: 1 } }, { coachPrompt: [] }, { hevyApiKey: 7 }]) {
			const res = await put(body);
			expect(res.status, JSON.stringify(body)).toBe(400);
			expect((await res.json()).code).toBe('bad_request');
		}
	});

	it('still rejects an unknown timezone and accepts a real one', async () => {
		expect((await put({ timezone: 'Mars/Olympus' })).status).toBe(400);
		const ok = await put({ timezone: 'Europe/Prague', llmModel: 'gpt-test' });
		expect(ok.status).toBe(200);
		const body = await ok.json();
		expect(body.timezone).toBe('Europe/Prague');
		expect(body.llmModel).toBe('gpt-test');
	});

	it('clears a stored value when sent null', async () => {
		const res = await put({ timezone: null, llmModel: null });
		expect(res.status).toBe(200);
		const body = await res.json();
		// falls back to the system zone / .env default instead of the empty string
		expect(body.timezone).not.toBe('');
		expect(body.llmModel).not.toBe('');
	});
});

describe('DELETE /api/coach/[threadId]', () => {
	it('returns 404 for a thread that does not exist', async () => {
		const res = await threadDELETE({ params: { threadId: 'ghost-thread' } });
		expect(res.status).toBe(404);
		expect((await res.json()).code).toBe('not_found');
	});

	it('deletes an existing thread once', async () => {
		const now = new Date().toISOString();
		getDb()
			.prepare('INSERT INTO coach_threads (id, title, created_at, updated_at, model) VALUES (?, ?, ?, ?, ?)')
			.run('t-1', 'Test thread', now, now, 'test-model');
		getDb()
			.prepare('INSERT INTO coach_messages (thread_id, role, content, tool_name, created_at) VALUES (?, ?, ?, NULL, ?)')
			.run('t-1', 'user', 'hello', now);

		const res = await threadDELETE({ params: { threadId: 't-1' } });
		expect(res.status).toBe(200);
		expect((await res.json()).ok).toBe(true);
		expect((await threadDELETE({ params: { threadId: 't-1' } })).status).toBe(404);
		// ON DELETE CASCADE leaves no orphan messages
		expect(getDb().prepare('SELECT COUNT(*) AS n FROM coach_messages WHERE thread_id = ?').get('t-1')).toEqual({
			n: 0
		});
	});
});

describe('memory pack staleness', () => {
	it('is fresh right after a sync', () => {
		setMeta('last_sync_at', new Date().toISOString());
		expect(buildMemoryPack().staleDays).toBe(0);
	});

	it('counts a sync from two days ago as stale', () => {
		setMeta('last_sync_at', new Date(Date.now() - 2 * 86400000 - 3600000).toISOString());
		expect(buildMemoryPack().staleDays).toBe(2);
	});

	it('is null when the mirror was never synced', () => {
		setMeta('last_sync_at', '');
		expect(buildMemoryPack().staleDays).toBeNull();
	});
});
// [AI - END]
