// [AI ASSISTED CODE]
import { overview, weeklyVolumes, muscleGroupBalance, personalRecords, recentSessions } from '#lib/server/analytics.js';
import { buildMemoryPack } from '#lib/server/memory.js';
import { syncProgress } from '#lib/server/sync.js';
import { llmConfig } from '#lib/server/config.js';

export function load() {
	return {
		overview: overview(),
		weekly: weeklyVolumes(12),
		muscleBalance: muscleGroupBalance(4),
		records: personalRecords(8),
		recent: recentSessions(8),
		sync: syncProgress(),
		memoryTokens: Math.round(buildMemoryPack().markdown.length / 4),
		llmModel: llmConfig().model,
		llmReady: Boolean(llmConfig().apiKey)
	};
}
