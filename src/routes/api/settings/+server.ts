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
	if (body.timezone !== undefined && !isValidTimezone(body.timezone))
		return badRequest(`"${body.timezone}" is not a valid IANA timezone.`);

	try {
		const previousTz = publicSettings().timezone;
		applySettingsPatch(body);
		// Cached calendar dates depend on the zone, so rebuild them when it changes.
		if (body.timezone !== undefined && body.timezone !== previousTz) recomputeLocalDates(body.timezone);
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
