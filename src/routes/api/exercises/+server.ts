// [AI ASSISTED CODE]
import { errorResponse, intParam, json } from '#lib/server/http.js';
import { exerciseSummaries, searchExercises } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		const q = url.searchParams.get('q');
		const muscle = url.searchParams.get('muscle');
		// [AI - BEGIN] intParam: a non-numeric limit used to become NaN and fail in SQL
		const limit = intParam(url, 'limit', 80, 1, 200);
		// [AI - END]
		if (muscle && !MUSCLE_GROUPS.includes(muscle as (typeof MUSCLE_GROUPS)[number]))
			return json({ error: 'Unknown muscle group.', code: 'bad_request' }, { status: 400 });

		if (q && q.trim()) return json({ mode: 'search', rows: searchExercises(q, limit) });
		return json({ mode: 'summary', rows: exerciseSummaries({ limit, muscleGroup: muscle ?? undefined }) });
	} catch (err) {
		return errorResponse(err);
	}
}
