// [AI ASSISTED CODE]
import { publicSettings } from '#lib/server/config.js';
import { syncProgress } from '#lib/server/sync.js';
import { getMeta } from '#lib/server/db.js';
import { SYSTEM_PROMPT_BASE } from '#lib/server/coach.js';

export function load() {
	return {
		settings: publicSettings(),
		defaultCoachPrompt: SYSTEM_PROMPT_BASE,
		sync: syncProgress(),
		athlete: getMeta('display_name') ?? null,
		username: getMeta('username') ?? null,
		weightUnit: getMeta('weight_unit') ?? null
	};
}
