// [AI ASSISTED CODE] The gate: one password, one signed cookie, one lockout.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
	authEnabled,
	clearAttempts,
	clientIp,
	hasBearerPassword,
	hasValidSession,
	lockedOut,
	passwordMatches,
	registerFailure,
	requestIsSecure,
	resetAttempts,
	safeNext,
	sessionToken,
	SESSION_COOKIE
} from '../src/lib/server/auth.js';

const PASSWORD = 's3cret-training-pass';

// process.env beats the .env file in readEnv, so a stub is enough to control the secret.
beforeEach(() => {
	process.env.APP_PASSWORD = PASSWORD;
	resetAttempts();
});

afterEach(() => {
	delete process.env.APP_PASSWORD;
});

describe('authEnabled', () => {
	it('is on once a password is set', () => {
		expect(authEnabled()).toBe(true);
	});
});

describe('passwordMatches', () => {
	it('accepts the configured password', () => {
		expect(passwordMatches(PASSWORD)).toBe(true);
	});
	it('rejects wrong, empty and near-miss passwords', () => {
		expect(passwordMatches('nope')).toBe(false);
		expect(passwordMatches('')).toBe(false);
		expect(passwordMatches(`${PASSWORD}x`)).toBe(false);
		expect(passwordMatches(PASSWORD.slice(0, 6))).toBe(false);
	});
});

describe('session cookie', () => {
	it('is stable for a password and changes with it', () => {
		expect(sessionToken()).toBe(sessionToken());
		const before = sessionToken();
		process.env.APP_PASSWORD = 'other-password';
		expect(sessionToken()).not.toBe(before);
	});

	it('accepts a signed cookie, with or without neighbours', () => {
		const token = sessionToken();
		expect(hasValidSession(`${SESSION_COOKIE}=${token}`)).toBe(true);
		expect(hasValidSession(`theme=dark; ${SESSION_COOKIE}=${token}; other=1`)).toBe(true);
	});

	it('rejects tampered, absent and wrong-length cookies', () => {
		const token = sessionToken();
		expect(hasValidSession(`${SESSION_COOKIE}=${token.slice(0, -1)}0`)).toBe(false);
		expect(hasValidSession(`${SESSION_COOKIE}=${token}ab`)).toBe(false);
		expect(hasValidSession(`${SESSION_COOKIE}=${token.substring(0, 20)}`)).toBe(false);
		expect(hasValidSession('theme=dark')).toBe(false);
		expect(hasValidSession(null)).toBe(false);
	});

	it('rejects a cookie signed by a different password', () => {
		process.env.APP_PASSWORD = 'other-password';
		const foreign = sessionToken();
		process.env.APP_PASSWORD = PASSWORD;
		expect(hasValidSession(`${SESSION_COOKIE}=${foreign}`)).toBe(false);
	});
});

describe('bearer credentials', () => {
	it('accepts the password and nothing else', () => {
		expect(hasBearerPassword(`Bearer ${PASSWORD}`)).toBe(true);
		expect(hasBearerPassword(`bearer ${PASSWORD}`)).toBe(true);
		expect(hasBearerPassword('Basic YWxhZGRpbjpvcGVuc2VzYW1l')).toBe(false);
		expect(hasBearerPassword(`Bearer ${PASSWORD}-extra`)).toBe(false);
		expect(hasBearerPassword(`Bearer `)).toBe(false);
		expect(hasBearerPassword(null)).toBe(false);
	});
});

describe('requestIsSecure', () => {
	// adapter-node assumes https without PROTOCOL_HEADER, so only the proxy header is trusted.
	it('trusts the proxy protocol header', () => {
		expect(requestIsSecure(new Request('http://x/', { headers: { 'x-forwarded-proto': 'https' } }))).toBe(true);
		expect(requestIsSecure(new Request('http://x/', { headers: { 'x-forwarded-proto': 'https, http' } }))).toBe(true);
		expect(requestIsSecure(new Request('http://x/', { headers: { 'x-forwarded-proto': 'http' } }))).toBe(false);
	});
	it('treats an unproxied request as plain http', () => {
		expect(requestIsSecure(new Request('http://x/'))).toBe(false);
	});
});

describe('safeNext', () => {
	it('keeps in-app paths and drops their query strings', () => {
		expect(safeNext('/coach')).toBe('/coach');
		expect(safeNext('/exercises/42')).toBe('/exercises/42');
		expect(safeNext('/history?page=3')).toBe('/history');
	});
	it('falls back to the dashboard for anything else', () => {
		expect(safeNext(null)).toBe('/');
		expect(safeNext('')).toBe('/');
		expect(safeNext('//evil.example')).toBe('/');
		expect(safeNext('https://evil.example')).toBe('/');
		expect(safeNext('../secrets')).toBe('/');
		expect(safeNext('/../secrets')).toBe('/');
	});
});

describe('lockout', () => {
	it('allows the first attempts and blocks after eight failures', () => {
		expect(lockedOut('10.0.0.1')).toBe(0);
		for (let i = 0; i < 7; i += 1) registerFailure('10.0.0.1');
		expect(lockedOut('10.0.0.1')).toBe(0);
		registerFailure('10.0.0.1');
		expect(lockedOut('10.0.0.1')).toBeGreaterThan(0);
	});

	it('blocks one client without blocking another', () => {
		for (let i = 0; i < 8; i += 1) registerFailure('10.0.0.1');
		expect(lockedOut('10.0.0.2')).toBe(0);
	});

	it('clears on a successful sign-in', () => {
		for (let i = 0; i < 8; i += 1) registerFailure('10.0.0.1');
		clearAttempts('10.0.0.1');
		expect(lockedOut('10.0.0.1')).toBe(0);
	});

	it('reads the client address from proxy headers', () => {
		expect(clientIp(new Request('http://x/', { headers: { 'x-forwarded-for': '10.0.0.9, 10.0.0.1' } }))).toBe('10.0.0.9');
		expect(clientIp(new Request('http://x/', { headers: { 'x-real-ip': '10.0.0.5' } }))).toBe('10.0.0.5');
		expect(clientIp(new Request('http://x/'))).toBe('local');
	});
});

describe('without a configured password', () => {
	it('leaves the app open', async () => {
		// Fresh modules + a directory with no .env: nothing can supply a secret.
		vi.resetModules();
		const cwd = process.cwd();
		const empty = mkdtempSync(tmpdir() + '/hevyauth-');
		process.env.APP_PASSWORD = '';
		try {
			process.chdir(empty);
			const gate = await import('../src/lib/server/auth.js');
			expect(gate.authEnabled()).toBe(false);
			expect(gate.passwordMatches('anything')).toBe(false);
			expect(gate.hasValidSession(`${SESSION_COOKIE}=${sessionToken()}`)).toBe(false);
			expect(gate.hasBearerPassword('Bearer anything')).toBe(false);
		} finally {
			process.chdir(cwd);
			delete process.env.APP_PASSWORD;
			rmSync(empty, { recursive: true, force: true });
		}
	});
});
