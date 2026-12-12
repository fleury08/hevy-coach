// [AI ASSISTED CODE]
// One shared password, one signed cookie. This is a personal app, so there are no
// accounts, no password hashes in SQLite and no dependency: the secret lives in
// `APP_PASSWORD` and a request is trusted either by its session cookie or by
// `Authorization: Bearer <password>` (used by the sync cron).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readEnv } from './env.js';

export const SESSION_COOKIE = 'hevy_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const SESSION_PURPOSE = 'hevy-coach-session-v1';

/** Empty means protection is off, so local development stays friction-free. */
export function appPassword(): string {
	return readEnv('APP_PASSWORD') ?? '';
}

export function authEnabled(): boolean {
	return appPassword().length > 0;
}

/** Length-independent constant-time compare: both sides are hashed to 32 bytes first. */
function matches(a: string, b: string): boolean {
	return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

export function passwordMatches(candidate: string): boolean {
	const expected = appPassword();
	if (!expected) return false;
	return matches(candidate, expected);
}

/**
 * Deterministic for a given password, so restarting the server keeps signed-in browsers
 * working while changing the password revokes every session at once.
 */
export function sessionToken(): string {
	return createHmac('sha256', appPassword()).update(SESSION_PURPOSE).digest('hex');
}

function parseCookie(header: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const part of header.split(';')) {
		const eq = part.indexOf('=');
		if (eq <= 0) continue;
		const key = part.slice(0, eq).trim();
		const value = part.slice(eq + 1).trim();
		if (!key) continue;
		try {
			out[key] = decodeURIComponent(value);
		} catch {
			out[key] = value;
		}
	}
	return out;
}

export function hasValidSession(cookieHeader: string | null): boolean {
	if (!authEnabled() || !cookieHeader) return false;
	const raw = parseCookie(cookieHeader)[SESSION_COOKIE];
	if (!raw) return false;
	const expected = sessionToken();
	// timingSafeEqual throws on length mismatch, so compare lengths first.
	if (raw.length !== expected.length) return false;
	return timingSafeEqual(Buffer.from(raw, 'utf8'), Buffer.from(expected, 'utf8'));
}

/** Lets scripts (see `npm run sync:cron`) authenticate without a browser session. */
export function hasBearerPassword(header: string | null): boolean {
	if (!authEnabled() || !header) return false;
	const [scheme, ...rest] = header.split(' ');
	if (scheme?.toLowerCase() !== 'bearer') return false;
	return passwordMatches(rest.join(' ').trim());
}

export function sessionCookieOptions(secure: boolean) {
	return {
		path: '/',
		httpOnly: true,
		sameSite: 'lax' as const,
		maxAge: SESSION_MAX_AGE,
		secure
	};
}

/**
 * Only a proxy tells us the real protocol: adapter-node defaults to `https` when
 * `PROTOCOL_HEADER` is unset, so `url.protocol` lies about plain-http deployments.
 * A cookie without `Secure` still works everywhere, so we set the flag only when sure.
 */
export function requestIsSecure(request: Request): boolean {
	const forwarded = request.headers.get('x-forwarded-proto');
	return forwarded?.split(',')[0]?.trim() === 'https';
}

/** Only same-origin paths — a protocol-relative or absolute `next` must never be followed. */
export function safeNext(raw: string | null | undefined): string {
	if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('..')) return '/';
	const path = raw.split('?')[0];
	return path.startsWith('/') ? path : '/';
}

// --- Brute-force throttle -------------------------------------------------------------
// In-memory on purpose: a personal app behind one password needs a lockout, not a table.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

type Attempts = { count: number; first: number; blockedUntil: number };
const attempts = new Map<string, Attempts>();

export function clientIp(request: Request): string {
	const forwarded = request.headers.get('x-forwarded-for');
	if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
	return request.headers.get('x-real-ip') ?? 'local';
}

/** Seconds left of the lockout, or 0 when the client may try again. */
export function lockedOut(ip: string): number {
	const rec = attempts.get(ip);
	if (!rec) return 0;
	return rec.blockedUntil > Date.now() ? Math.ceil((rec.blockedUntil - Date.now()) / 1000) : 0;
}

export function registerFailure(ip: string): void {
	const now = Date.now();
	const rec = attempts.get(ip);
	if (!rec || now - rec.first > WINDOW_MS) {
		attempts.set(ip, { count: 1, first: now, blockedUntil: 0 });
	} else {
		rec.count += 1;
		if (rec.count >= MAX_ATTEMPTS) rec.blockedUntil = now + WINDOW_MS;
	}
	if (attempts.size > 1000) {
		for (const [key, entry] of attempts) {
			if (now - entry.first > WINDOW_MS) attempts.delete(key);
		}
	}
}

export function clearAttempts(ip: string): void {
	attempts.delete(ip);
}

export function resetAttempts(): void {
	attempts.clear();
}
