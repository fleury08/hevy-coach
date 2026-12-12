// [AI ASSISTED CODE] Sign-in endpoint.
// JSON rather than a form action on purpose: every other write in this app is a JSON fetch,
// and adapter-node assumes `https` unless PROTOCOL_HEADER is set — which makes Kit's CSRF
// origin check reject native form POSTs on a plain-http deployment (the usual `node build/index.js`).
import { badRequest, json, readJson } from '#lib/server/http.js';
import {
	authEnabled,
	clearAttempts,
	clientIp,
	lockedOut,
	passwordMatches,
	registerFailure,
	requestIsSecure,
	safeNext,
	sessionCookieOptions,
	sessionToken,
	SESSION_COOKIE
} from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

export const prerender = false;

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!authEnabled()) return json({ ok: true, next: '/' });

	const ip = clientIp(request);
	const retryAfter = lockedOut(ip);
	if (retryAfter > 0) {
		return json(
			{ error: 'Too many failed attempts. Wait before trying again.', code: 'locked', retryAfter },
			{ status: 429 }
		);
	}

	const body = await readJson<{ password?: unknown; next?: unknown }>(request);
	if (!body || typeof body.password !== 'string') return badRequest('Expected a JSON object with a password.');

	if (!passwordMatches(body.password)) {
		registerFailure(ip);
		return json({ error: 'Wrong password.', code: 'wrong_password' }, { status: 401 });
	}

	clearAttempts(ip);
	cookies.set(SESSION_COOKIE, sessionToken(), sessionCookieOptions(requestIsSecure(request)));
	return json({ ok: true, next: safeNext(typeof body.next === 'string' ? body.next : null) });
};
