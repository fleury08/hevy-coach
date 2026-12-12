// [AI - BEGIN]
// QOL quick win #9: PWA shell — manifest, icons, and the caching policy of the service
// worker. These are static files, so the test reads them instead of booting a browser.
import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { isPublicAsset, PUBLIC_ASSETS } from '../../src/hooks.server.js';

const STATIC = join(process.cwd(), 'static');
const read = (name: string) => readFileSync(join(STATIC, name), 'utf-8');

describe('manifest', () => {
	it('is valid JSON with the fields a browser needs to install', () => {
		const manifest = JSON.parse(read('manifest.webmanifest')) as Record<string, unknown>;
		expect(manifest.name).toBeTruthy();
		expect(manifest.short_name).toBeTruthy();
		expect(manifest.start_url).toBe('/');
		expect(manifest.scope).toBe('/');
		expect(manifest.display).toBe('standalone');
		expect(Array.isArray(manifest.icons)).toBe(true);
	});

	it('ships every icon it references, as a real PNG', () => {
		const manifest = JSON.parse(read('manifest.webmanifest')) as {
			icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
		};
		const sizes = manifest.icons.map((i) => i.sizes);
		expect(sizes).toContain('192x192');
		expect(sizes).toContain('512x512'); // Chrome requires a 512 to offer installation
		for (const icon of manifest.icons) {
			const file = join(STATIC, icon.src.replace(/^\//, ''));
			expect(existsSync(file)).toBe(true);
			expect(readFileSync(file).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
		}
		expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
	});

	it('is linked from the app shell', () => {
		const html = readFileSync(join(process.cwd(), 'src', 'app.html'), 'utf-8');
		expect(html).toContain('rel="manifest"');
		expect(html).toContain('name="theme-color"');
	});
});

describe('service worker', () => {
	const sw = () => readFileSync(join(process.cwd(), 'src', 'service-worker', 'index.ts'), 'utf-8');

	it('never touches the cache for API, login or logout requests', () => {
		const source = sw();
		expect(source).toContain('/api/');
		expect(source).toMatch(/NEVER_CACHE\s*=\s*\[[^\]]*\/api\\\//);
		expect(source).toContain('isPrivate(url.pathname)');
	});

	it('only stores build output and static assets', () => {
		const source = sw();
		expect(source).toContain("from '$app/manifest'");
		expect(source).toMatch(/immutable\.map/);
		expect(source).toMatch(/assets\.map/);
		// pages must go straight to the network
		expect(source).toMatch(/return await fetch\(request\)/);
	});

	it('is excluded from the app tsconfig, as Kit requires', () => {
		const tsconfig = JSON.parse(readFileSync(join(process.cwd(), 'tsconfig.json'), 'utf-8')) as {
			exclude: string[];
		};
		expect(tsconfig.exclude).toContain('src/service-worker');
		expect(existsSync(join(process.cwd(), 'src', 'service-worker', 'tsconfig.json'))).toBe(true);
	});
});

describe('password gate and the PWA shell', () => {
	it('lets the service worker, manifest and icons through unauthenticated', () => {
		for (const path of ['/service-worker.js', '/manifest.webmanifest', '/icon-192.png', '/favicon.svg']) {
			expect(isPublicAsset(path)).toBe(true);
			expect(PUBLIC_ASSETS).toContain(path);
		}
	});

	it('does not open anything else', () => {
		for (const path of ['/api/export', '/api/settings', '/settings', '/', '/icon-9999.png']) {
			expect(isPublicAsset(path)).toBe(false);
		}
	});
});
// [AI - END]
