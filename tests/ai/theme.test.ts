// [AI - BEGIN]
// QOL quick win #7: theme preference — stored server-side, validated, resettable.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDb, getDb } from '../../src/lib/server/db.js';
import { normalizeTheme, publicSettings, theme } from '../../src/lib/server/config.js';
import { PUT } from '../../src/routes/api/settings/+server.js';

beforeAll(() => {
	process.env.HEVY_DB_PATH = join(mkdtempSync(tmpdir() + '/hevytheme-'), 'test.db');
	getDb();
});

afterAll(() => closeDb());

const put = (body: unknown) =>
	PUT({
		request: new Request('http://local/api/settings', {
			method: 'PUT',
			body: JSON.stringify(body),
			headers: { 'content-type': 'application/json' }
		})
	});

describe('theme setting', () => {
	it('defaults to dark and reports it in public settings', () => {
		expect(theme()).toBe('dark');
		expect(publicSettings().theme).toBe('dark');
	});

	it('stores "light" and reads it back', async () => {
		const res = await put({ theme: 'light' });
		expect(res.status).toBe(200);
		expect((await res.json()).theme).toBe('light');
		expect(theme()).toBe('light');
	});

	it('normalizes case and surrounding spaces when saving', async () => {
		const res = await put({ theme: ' Light ' });
		expect(res.status).toBe(200);
		expect(theme()).toBe('light');
	});

	it('rejects a palette the CSS does not define', async () => {
		for (const bad of ['sepia', 'darklight', 1, true, { theme: 'light' }]) {
			const res = await put({ theme: bad });
			expect(res.status).toBe(400);
		}
		expect(theme()).toBe('light');
	});

	it('resets to dark when cleared', async () => {
		expect((await put({ theme: null })).status).toBe(200);
		expect(theme()).toBe('dark');
		expect((await put({ theme: '' })).status).toBe(200);
		expect(theme()).toBe('dark');
		// whitespace behaves like "" — same rule as the other settings
		await put({ theme: 'light' });
		expect((await put({ theme: '  ' })).status).toBe(200);
		expect(theme()).toBe('dark');
	});
});

describe('normalizeTheme', () => {
	it('only accepts "light", everything else is dark', () => {
		expect(normalizeTheme('light')).toBe('light');
		expect(normalizeTheme('LIGHT')).toBe('light');
		expect(normalizeTheme('dark')).toBe('dark');
		expect(normalizeTheme(undefined)).toBe('dark');
		expect(normalizeTheme(null)).toBe('dark');
		expect(normalizeTheme(42)).toBe('dark');
	});
});
// [AI - END]
