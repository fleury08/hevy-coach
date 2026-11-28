// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { sessionPage } from '#lib/server/analytics.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		return json(
			sessionPage({
				limit: Number(url.searchParams.get('limit') ?? 20),
				offset: Number(url.searchParams.get('offset') ?? 0),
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
