// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { exerciseDetail } from '#lib/server/exercises.js';

export const prerender = false;

export async function GET({ params }: { params: { id: string } }) {
	try {
		const card = await exerciseDetail(params.id);
		if (!card) return json({ error: 'Exercise not found.', code: 'not_found' }, { status: 404 });
		return json(card);
	} catch (err) {
		return errorResponse(err);
	}
}
