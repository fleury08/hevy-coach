// [AI ASSISTED CODE]
import { overview, weeklyVolumes, muscleGroupBalance, personalRecords, recentSessions } from '#lib/server/analytics.js';
import { buildMemoryPack } from '#lib/server/memory.js';
import { syncProgress } from '#lib/server/sync.js';
import { llmConfig } from '#lib/server/config.js';
import { getMeta } from '#lib/server/db.js';

export function load() {
	// [AI - BEGIN] One pack build feeds both the token count and the staleness warning.
	const pack = buildMemoryPack();
	// [AI - END]
	return {
		overview: overview(),
		weekly: weeklyVolumes(12),
		muscleBalance: muscleGroupBalance(4),
		records: personalRecords(8),
		recent: recentSessions(8),
		sync: syncProgress(),
		memoryTokens: Math.round(pack.markdown.length / 4),
		// [AI - BEGIN] Drives the "mirror is stale" chip on the dashboard.
		staleDays: pack.staleDays,
		lastSync: getMeta('last_sync_at') ?? null,
		// [AI - END]
		llmModel: llmConfig().model,
		llmReady: Boolean(llmConfig().apiKey)
	};
}
