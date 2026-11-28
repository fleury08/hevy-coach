// [AI ASSISTED CODE]
import { publicSettings } from '#lib/server/config.js';
import { syncProgress } from '#lib/server/sync.js';
import { getMeta } from '#lib/server/db.js';

export function load() {
	return {
		settings: publicSettings(),
		sync: syncProgress(),
		athlete: getMeta('display_name') ?? null,
		username: getMeta('username') ?? null,
		weightUnit: getMeta('weight_unit') ?? null
	};
}
