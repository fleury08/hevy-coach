// [AI ASSISTED CODE]
import { hasHevyKey } from '#lib/server/config.js';
import { syncProgress, runSync } from '#lib/server/sync.js';

const STALE_MS = 6 * 60 * 60 * 1000;

/**
 * Refresh the mirror in the background on boot so the coach is never answering from
 * week-old data. Fire-and-forget: it must not delay or break the first request.
 */
export const init = async () => {
	try {
		if (!hasHevyKey()) return;
		const progress = syncProgress();
		if (progress.running) return;
		const last = progress.lastReport?.finishedAt;
		if (last && Date.now() - Date.parse(last) < STALE_MS) return;
		void runSync('incremental').catch(() => {
			/* recorded in sync_progress; the UI shows it */
		});
	} catch {
		// Never let a background refresh take the server down.
	}
};
