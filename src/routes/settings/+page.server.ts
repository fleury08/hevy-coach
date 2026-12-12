// [AI ASSISTED CODE]
import { publicSettings } from '#lib/server/config.js';
import { syncProgress } from '#lib/server/sync.js';
import { getMeta } from '#lib/server/db.js';
import { SYSTEM_PROMPT_BASE } from '#lib/server/coach.js';
// [AI - BEGIN] QOL #10: the export buttons show what they would actually contain.
import { exportCounts } from '#lib/server/export.js';
// [AI - END]

export function load() {
	return {
		settings: publicSettings(),
		defaultCoachPrompt: SYSTEM_PROMPT_BASE,
		sync: syncProgress(),
		athlete: getMeta('display_name') ?? null,
		username: getMeta('username') ?? null,
		weightUnit: getMeta('weight_unit') ?? null,
		// [AI - BEGIN]
		counts: exportCounts()
		// [AI - END]
	};
}
