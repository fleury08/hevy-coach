// [AI ASSISTED CODE]
// Reads config from process.env, falling back to a local `.env` file.
// [AI - BEGIN]
// Done by hand (no dotenv dependency) so the same module works in `vite dev` and in the
// built node server without a runtime dependency.
// [AI - END]
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

let cachedFile: Record<string, string> | null = null;

function envFile(): Record<string, string> {
	if (cachedFile) return cachedFile;
	const candidates = [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
	for (const path of candidates) {
		if (!existsSync(path)) continue;
		const out: Record<string, string> = {};
		for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
			const line = raw.trim();
			if (!line || line.startsWith('#')) continue;
			const eq = line.indexOf('=');
			if (eq === -1) continue;
			const key = line.slice(0, eq).trim();
			let value = line.slice(eq + 1).trim();
			// Strip optional quotes; ignore inline comments on unquoted values.
			if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
			else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
			else value = value.replace(/\s+#.*$/, '').trim();
			out[key] = value;
		}
		cachedFile = out;
		return out;
	}
	cachedFile = {};
	return cachedFile;
}

/** Empty strings are treated as "not set" so blank .env lines don't shadow real values. */
export function readEnv(name: string): string | undefined {
	const fromProcess = process.env[name];
	if (fromProcess !== undefined && fromProcess !== '') return fromProcess;
	const fromFile = envFile()[name];
	return fromFile === '' ? undefined : fromFile;
}

export function readEnvInt(name: string, fallback: number): number {
	const raw = readEnv(name);
	if (raw === undefined) return fallback;
	const n = Number.parseInt(raw, 10);
	return Number.isFinite(n) ? n : fallback;
}
