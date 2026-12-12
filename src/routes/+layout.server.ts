// [AI ASSISTED CODE] Server load: DB is only reachable server-side.
import { authEnabled } from '#lib/server/auth.js';
import { publicSettings } from '#lib/server/config.js';
import { syncProgress } from '#lib/server/sync.js';
import { overview } from '#lib/server/analytics.js';
import { getMeta } from '#lib/server/db.js';

export function load() {
	try {
		return {
			settings: publicSettings(),
			sync: syncProgress(),
			overview: overview(),
			athlete: getMeta('display_name') ?? getMeta('username') ?? null,
			authEnabled: authEnabled()
		};
	} catch (err) {
		// A missing DB or unreadable settings must not take the whole shell down.
		return {
			settings: null,
			sync: null,
			overview: null,
			athlete: null,
			authEnabled: false,
			loadError: err instanceof Error ? err.message : String(err)
		};
	}
}
