// [AI ASSISTED CODE]
import { HevyError } from './hevy.js';

export function json(data: unknown, init?: ResponseInit): Response {
	return new Response(JSON.stringify(data), {
		...init,
		headers: { 'content-type': 'application/json; charset=utf-8', ...(init?.headers ?? {}) }
	});
}

/** Turns thrown errors into a shape the UI can show without leaking secrets. */
export function errorResponse(err: unknown): Response {
	if (err instanceof HevyError) {
		return json(
			{ error: err.message, code: err.code, status: err.status },
			// [AI - BEGIN] any client error (401/403/409…) keeps its status; only 5xx becomes 502
			{ status: err.status >= 400 && err.status < 500 ? err.status : 502 }
			// [AI - END]
		);
	}
	const message = err instanceof Error ? err.message : String(err);
	// Never echo an Authorization/api-key value that somehow ended up in a message.
	const safe = message.replace(/(api-key|authorization)\s*[:=]\s*\S+/gi, '$1: [redacted]');
	return json({ error: safe, code: 'internal' }, { status: 500 });
}

export function badRequest(message: string): Response {
	return json({ error: message, code: 'bad_request' }, { status: 400 });
}

export async function readJson<T>(request: Request): Promise<T | null> {
	try {
		return (await request.json()) as T;
	} catch {
		return null;
	}
}

// [AI - BEGIN]
/** Integer query parameter, clamped. `?limit=abc` must never reach SQL as NaN. */
export function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
	const raw = url.searchParams.get(name);
	if (raw === null || raw.trim() === '') return fallback;
	const n = Number(raw);
	if (!Number.isFinite(n)) return fallback;
	return Math.min(max, Math.max(min, Math.round(n)));
}
// [AI - END]
