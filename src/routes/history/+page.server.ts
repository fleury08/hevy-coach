// [AI ASSISTED CODE]
import { sessionPage } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export function load({ url }) {
	// [AI - BEGIN] Quick date-range chips arrive as ?days=7|30|90 and map onto `since`.
	const daysParam = url.searchParams.get('days') ?? '';
	const days = ['7', '30', '90'].includes(daysParam) ? daysParam : 'all';
	const since = days !== 'all' ? new Date(Date.now() - Number(days) * 86400000).toISOString().slice(0, 10) : undefined;
	// [AI - END]
	return {
		page: sessionPage({
			limit: 25,
			offset: Number(url.searchParams.get('offset') ?? 0),
			query: url.searchParams.get('q') ?? undefined,
			muscleGroup: url.searchParams.get('muscle') ?? undefined,
			// [AI - BEGIN]
			since
			// [AI - END]
		}),
		muscles: MUSCLE_GROUPS,
		// [AI - BEGIN]
		days
		// [AI - END]
	};
}
