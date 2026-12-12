// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { llmConfig } from '#lib/server/config.js';

export const prerender = false;

/** Lists models from the configured OpenAI-compatible endpoint, for the Settings picker. */
export async function GET() {
	const cfg = llmConfig();
	try {
		const res = await fetch(`${cfg.baseUrl}/models`, {
			headers: cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {},
			signal: AbortSignal.timeout(15_000)
		});
		if (!res.ok)
			return json(
				{ models: [], error: `endpoint returned ${res.status}` },
				{ status: res.status === 401 ? 401 : 502 }
			);
		const data = (await res.json().catch(() => ({ data: [] }))) as { data?: Array<{ id: string }> };
		const models = (data.data ?? []).map((m) => m.id).sort();
		return json({ models, baseUrl: cfg.baseUrl });
	} catch (err) {
		return errorResponse(err);
	}
}
