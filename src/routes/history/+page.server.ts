// [AI ASSISTED CODE]
import { sessionPage } from '#lib/server/analytics.js';
import { timezone } from '#lib/server/config.js';
// [AI - BEGIN] Calendar maths in the user's timezone, not UTC.
import { addDays, todayIn } from '#lib/server/dates.js';
import { intParam } from '#lib/server/http.js';
// [AI - END]
import { MUSCLE_GROUPS } from '#lib/types.js';

export function load({ url }) {
	// [AI - BEGIN] Quick date-range chips arrive as ?days=7|30|90 and map onto `since`.
	const daysParam = url.searchParams.get('days') ?? '';
	const days = ['7', '30', '90'].includes(daysParam) ? daysParam : 'all';
	const today = todayIn(timezone());
	const since = days !== 'all' ? addDays(today, -Number(days)) : undefined;
	// [AI - END]
	return {
		page: sessionPage({
			limit: 25,
			// [AI - BEGIN] clamped: ?offset=abc used to reach SQL as NaN
			offset: intParam(url, 'offset', 0, 0, 100000),
			// [AI - END]
			query: url.searchParams.get('q') ?? undefined,
			muscleGroup: url.searchParams.get('muscle') ?? undefined,
			// [AI - BEGIN]
			since
			// [AI - END]
		}),
		muscles: MUSCLE_GROUPS,
		// [AI - BEGIN] Echo the URL filters back so the client inputs match what was loaded.
		q: url.searchParams.get('q') ?? '',
		muscle: url.searchParams.get('muscle') ?? '',
		days,
		today
		// [AI - END]
	};
}
