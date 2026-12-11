// [AI - BEGIN]
// QOL quick win #3 (backend half): the 7/30/90-day chips on /history map to a `since` filter
// on sessionPage — verify the date filtering itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb } from '../../src/lib/server/db.js';
import { sessionPage } from '../../src/lib/server/analytics.js';

const day = (ms: number) => new Date(Date.now() + ms).toISOString().slice(0, 10);

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevyhistory-'), 'test.db');
	const db = getDb();
	const ins = db.prepare(
		`INSERT INTO workouts (id, title, start_time, start_date, duration_seconds, working_sets, total_tonnage)
		 VALUES (?, ?, ?, ?, 3600, 10, 5000)`
	);
	ins.run('w-old', 'Old session', `${day(-40 * 86400000)}T10:00:00Z`, day(-40 * 86400000));
	ins.run('w-new', 'Recent session', `${day(-2 * 86400000)}T10:00:00Z`, day(-2 * 86400000));
});

afterAll(() => closeDb());

describe('sessionPage since filter (date chips)', () => {
	it('returns everything without a since', () => {
		expect(sessionPage({ limit: 25 }).total).toBe(2);
	});

	it('filters to the last 7 days when since is 7 days ago', () => {
		const page = sessionPage({ limit: 25, since: day(-7 * 86400000) });
		expect(page.total).toBe(1);
		expect(page.rows[0].id).toBe('w-new');
	});

	it('combines since with the text query', () => {
		expect(sessionPage({ limit: 25, since: day(-7 * 86400000), query: 'old' }).total).toBe(0);
		expect(sessionPage({ limit: 25, since: day(-7 * 86400000), query: 'recent' }).total).toBe(1);
	});
});
// [AI - END]
