// [AI ASSISTED CODE]
import { errorResponse, json, readJson, badRequest } from '#lib/server/http.js';
import { applySettingsPatch, publicSettings, type SettingsPatch } from '#lib/server/config.js';
import { recomputeLocalDates } from '#lib/server/sync.js';
import * as hevy from '#lib/server/hevy.js';

export const prerender = false;

export function GET() {
	return json(publicSettings());
}

function isValidTimezone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat('en-CA', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

export async function PUT({ request }: { request: Request }) {
	const body = await readJson<SettingsPatch>(request);
	if (!body || typeof body !== 'object') return badRequest('Expected a JSON object.');

	// [AI - BEGIN]
	// Every field is trimmed server-side, so a number/array used to crash inside .trim()
	// and come back as 500 rather than a clear 400.
	const fields: Array<keyof SettingsPatch> = [
		'hevyApiKey',
		'llmApiKey',
		'llmBaseUrl',
		'llmModel',
		'timezone',
		// [AI - BEGIN]
		'theme',
		// [AI - END]
		'coachPrompt'
	];
	for (const key of fields) {
		const value = body[key];
		if (value !== undefined && value !== null && typeof value !== 'string')
			return badRequest(`${key} must be a string, null or omitted.`);
	}
	// [AI - END]
	if (typeof body.timezone === 'string' && !isValidTimezone(body.timezone))
		return badRequest(`"${body.timezone}" is not a valid IANA timezone.`);
	// [AI - BEGIN] QOL #7: only the two palettes the CSS defines. "" and null are "reset to
	// the dark default", matching how every other setting clears its stored value.
	if (
		typeof body.theme === 'string' &&
		body.theme.trim() !== '' &&
		!['dark', 'light'].includes(body.theme.trim().toLowerCase())
	)
		return badRequest(`theme must be "dark" or "light", got "${body.theme}".`);
	// [AI - END]

	try {
		// [AI - BEGIN] Compare the *effective* zones: a patch may clear the stored value
		// (null), which falls back to .env or the system zone.
		const previousTz = publicSettings().timezone;
		applySettingsPatch(body);
		const nextTz = publicSettings().timezone;
		// Cached calendar dates depend on the zone, so rebuild them when it changes.
		if (nextTz !== previousTz) recomputeLocalDates(nextTz);
		// [AI - END]
		return json(publicSettings());
	} catch (err) {
		return errorResponse(err);
	}
}

/** Verifies the stored key against Hevy and echoes account info (never the key). */
export async function POST() {
	try {
		const info = await hevy.getUserInfo();
		return json({ ok: true, user: info.data });
	} catch (err) {
		return errorResponse(err);
	}
}
