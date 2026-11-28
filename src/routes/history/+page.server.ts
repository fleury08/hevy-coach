// [AI ASSISTED CODE]
import { sessionPage } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export function load({ url }) {
	return {
		page: sessionPage({
			limit: 25,
			offset: Number(url.searchParams.get('offset') ?? 0),
			query: url.searchParams.get('q') ?? undefined,
			muscleGroup: url.searchParams.get('muscle') ?? undefined
		}),
		muscles: MUSCLE_GROUPS
	};
}
