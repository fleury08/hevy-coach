// [AI ASSISTED CODE]
// Lets you inspect exactly what the coach "remembers" — useful for debugging prompts.
import { errorResponse, json } from '#lib/server/http.js';
import { buildMemoryPack } from '#lib/server/memory.js';

export const prerender = false;

export function GET() {
	try {
		const pack = buildMemoryPack();
		return json({
			...pack,
			approxTokens: Math.round(pack.markdown.length / 4)
		});
	} catch (err) {
		return errorResponse(err);
	}
}
