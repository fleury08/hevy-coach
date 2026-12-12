// [AI - BEGIN]
// QOL quick win #9: installable PWA. SvelteKit bundles and registers this automatically
// because it sits in `src/service-worker/`. Its job is to make repeat loads instant and to
// let the app run as an installed tile at the gym — never to store training data.
//
// Policy that must not be loosened:
//   • only build output and `static/` assets are cacheable (content-hashed filenames),
//   • `/api/*`, `/login` and `/logout` are never read or written to the cache: they carry
//     your mirror behind a password and a stale copy would be both wrong and a leak,
//   • pages are network-only, so a sync is visible on the next navigation.
import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';
import { resolve } from '$app/paths';

const CACHE = `hevy-coach-${version}`;

/** Absolute pathnames of everything we may store: Vite output + `static/`. */
const CACHEABLE = [...immutable.map((a) => a.path), ...assets.map((a) => a.path)].map(resolve);

const NEVER_CACHE = [/^\/api\//, /^\/login$/, /^\/logout$/];

function isCacheable(pathname: string): boolean {
	return CACHEABLE.includes(pathname);
}

function isPrivate(pathname: string): boolean {
	return NEVER_CACHE.some((re) => re.test(pathname));
}

const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="theme-color" content="#0a0b0d" />
		<title>Hevy Coach — offline</title>
		<style>
			body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0a0b0d; color: #e7ecf2;
				font: 15px/1.6 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; padding: 24px; }
			h1 { font-size: 18px; margin: 0 0 8px; }
			p { margin: 0; color: #99a3b1; max-width: 42ch; }
		</style>
	</head>
	<body>
		<main>
			<h1>Hevy Coach is offline</h1>
			<p>The mirror lives in SQLite on your server, so nothing can be read without it.
				Reach the server and reload.</p>
		</main>
	</body>
</html>`;

self.addEventListener('install', (event) => {
	async function precache() {
		const cache = await caches.open(CACHE);
		// allSettled, not all(): behind APP_PASSWORD a static file can answer 401 in
		// `npm run dev`, and one miss must not abort the whole install.
		await Promise.allSettled(CACHEABLE.map((path) => cache.add(path)));
	}
	event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	async function purgeOldCaches() {
		for (const key of await caches.keys()) {
			if (key !== CACHE) await caches.delete(key);
		}
	}
	event.waitUntil(purgeOldCaches().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
	const request = event.request;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (isPrivate(url.pathname)) return;

	async function respond(): Promise<Response> {
		const cache = await caches.open(CACHE);

		// Hashed build files and static assets: cache first, refill once from the network.
		if (isCacheable(url.pathname)) {
			const stored = await cache.match(url.pathname);
			if (stored) return stored;
			const fresh = await fetch(request);
			if (fresh.ok) await cache.put(url.pathname, fresh.clone());
			return fresh;
		}

		// Everything else goes to the server untouched.
		try {
			return await fetch(request);
		} catch (err) {
			if (request.mode === 'navigate') {
				return new Response(OFFLINE_PAGE, {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' }
				});
			}
			throw err;
		}
	}

	event.respondWith(respond());
});
// [AI - END]
