// [AI ASSISTED CODE]
import { llmConfig } from '#lib/server/config.js';

export function load() {
	const cfg = llmConfig();
	return { model: cfg.model, baseUrl: cfg.baseUrl, hasKey: Boolean(cfg.apiKey) };
}
