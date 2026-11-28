// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { sessionDetail } from '#lib/server/analytics.js';

export const prerender = false;

export function GET({ params }: { params: { id: string } }) {
	try {
		const detail = sessionDetail(params.id);
		if (!detail) return json({ error: 'Workout not found.', code: 'not_found' }, { status: 404 });
		return json(detail);
	} catch (err) {
		return errorResponse(err);
	}
}
