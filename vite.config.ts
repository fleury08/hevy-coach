// [AI ASSISTED CODE] SvelteKit 3 configuration.
// NOTE: Kit 3 removed `svelte.config.js` — everything goes through sveltekit() here.
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			preprocess: vitePreprocess(),
			adapter: adapter({ out: 'build' }),
			// The app is fully dynamic (SQLite + Hevy proxy), so never prerender.
			prerender: { entries: [] },
			compilerOptions: { runes: true }
		})
	],
	ssr: {
		// Native addon — must stay external or Vite tries to bundle the .node binary.
		external: ['better-sqlite3']
	},
	server: {
		port: 5177,
		host: '127.0.0.1'
	},
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node',
		globals: true
	}
});
