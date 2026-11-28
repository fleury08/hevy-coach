// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { exerciseSummaries, searchExercises } from '#lib/server/analytics.js';
import { MUSCLE_GROUPS } from '#lib/types.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		const q = url.searchParams.get('q');
		const muscle = url.searchParams.get('muscle');
		const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 80)));
		if (muscle && !MUSCLE_GROUPS.includes(muscle as (typeof MUSCLE_GROUPS)[number]))
			return json({ error: 'Unknown muscle group.', code: 'bad_request' }, { status: 400 });

		if (q && q.trim()) return json({ mode: 'search', rows: searchExercises(q, limit) });
		return json({ mode: 'summary', rows: exerciseSummaries({ limit, muscleGroup: muscle ?? undefined }) });
	} catch (err) {
		return errorResponse(err);
	}
}
