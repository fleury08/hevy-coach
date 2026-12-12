// [AI ASSISTED CODE]
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { json } from '#lib/server/http.js';
import { authEnabled, hasBearerPassword, hasValidSession } from '#lib/server/auth.js';
import { hasHevyKey } from '#lib/server/config.js';
import { syncProgress, runSync } from '#lib/server/sync.js';

const STALE_MS = 6 * 60 * 60 * 1000;

// [AI - BEGIN]
// QOL #9: the PWA shell. In production adapter-node answers these from `build/client`
// before the Kit hook ever runs, but `vite dev` sends them through `handle`, so the gate
// would 401 the service worker and the manifest and the tile never installs.
// This list is deliberately explicit: public, non-secret static files only.
export const PUBLIC_ASSETS = [
	'/favicon.svg',
	'/favicon.ico',
	'/manifest.webmanifest',
	'/service-worker.js',
	'/icon-192.png',
	'/icon-512.png',
	'/icon-maskable-512.png'
];

export function isPublicAsset(pathname: string): boolean {
	return PUBLIC_ASSETS.includes(pathname);
}
// [AI - END]

/**
 * Refresh the mirror in the background on boot so the coach is never answering from
 * week-old data. Fire-and-forget: it must not delay or break the first request.
 */
export const init = async () => {
	try {
		if (!hasHevyKey()) return;
		const progress = syncProgress();
		if (progress.running) return;
		const last = progress.lastReport?.finishedAt;
		if (last && Date.now() - Date.parse(last) < STALE_MS) return;
		void runSync('incremental').catch(() => {
			/* recorded in sync_progress; the UI shows it */
		});
	} catch {
		// Never let a background refresh take the server down.
	}
};

/**
 * Password gate. Pages bounce to /login, API calls answer 401 so the UI can show a
 * real message instead of rendering an empty dashboard. Assets stay open — the login
 * page needs them.
 *
 * The gate keys off `event.route.id` rather than the raw pathname: route ids are already
 * decoded, so a percent-encoded path can't slip past the allow-list.
 */
export const handle: Handle = async ({ event, resolve }) => {
	if (!authEnabled()) return resolve(event);

	const id = event.route.id ?? decodeURIComponent(event.url.pathname);
	// [AI - BEGIN] PWA assets (see PUBLIC_ASSETS) stay open, like the favicon already is.
	if (id === '/login' || id === '/api/login' || id === '/logout' || id.startsWith('/_app/') || isPublicAsset(id))
		return resolve(event);
	// [AI - END]

	const cookies = event.request.headers.get('cookie');
	const authorization = event.request.headers.get('authorization');
	if (hasValidSession(cookies) || hasBearerPassword(authorization)) return resolve(event);

	if (id.startsWith('/api/')) return json({ error: 'Sign in required.', code: 'unauthorized' }, { status: 401 });

	const next = decodeURIComponent(event.url.pathname);
	throw redirect(303, `/login?next=${encodeURIComponent(next)}`);
};
