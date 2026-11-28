// [AI ASSISTED CODE]
import { exerciseSummaries } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export function load({ url }) {
	return {
		rows: exerciseSummaries({
			limit: Number(url.searchParams.get('limit') ?? 120),
			muscleGroup: url.searchParams.get('muscle') ?? undefined
		}),
		muscles: MUSCLE_GROUPS
	};
}
