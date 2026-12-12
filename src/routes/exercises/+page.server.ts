// [AI ASSISTED CODE]
import { exerciseSummaries } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export function load({ url }) {
	// [AI - BEGIN] Clamp like /api/exercises does: `?limit=abc` used to reach SQL as NaN.
	const rawLimit = Number(url.searchParams.get('limit') ?? 120);
	const limit = Number.isFinite(rawLimit) ? Math.min(300, Math.max(1, Math.round(rawLimit))) : 120;
	const muscle = url.searchParams.get('muscle') ?? undefined;
	// [AI - END]
	return {
		rows: exerciseSummaries({ limit, muscleGroup: muscle }),
		muscles: MUSCLE_GROUPS,
		// [AI - BEGIN] Echo the URL filters so the client inputs match the rendered list.
		q: url.searchParams.get('q') ?? '',
		muscle: muscle ?? ''
		// [AI - END]
	};
}
