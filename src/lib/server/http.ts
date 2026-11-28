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
			{ status: err.status === 401 ? 401 : err.status === 403 ? 403 : 502 }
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
