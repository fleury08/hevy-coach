// [AI ASSISTED CODE]
import { errorResponse, intParam, json } from '#lib/server/http.js';
import { sessionPage } from '#lib/server/analytics.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		return json(
			sessionPage({
				// [AI - BEGIN] clamped: a non-numeric ?limit= used to reach SQL as NaN
				limit: intParam(url, 'limit', 20, 1, 200),
				offset: intParam(url, 'offset', 0, 0, 100000),
				// [AI - END]
				query: url.searchParams.get('q') ?? undefined,
				muscleGroup: url.searchParams.get('muscle') ?? undefined,
				since: url.searchParams.get('since') ?? undefined,
				until: url.searchParams.get('until') ?? undefined
			})
		);
	} catch (err) {
		return errorResponse(err);
	}
}
