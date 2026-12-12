// [AI ASSISTED CODE]
import { error } from '@sveltejs/kit';
import { exerciseDetail } from '#lib/server/exercises.js';
import { personalRecords } from '#lib/server/analytics.js';

export async function load({ params }) {
	const card = await exerciseDetail(params.id);
	if (!card) throw error(404, 'Exercise not found. Run a full sync so the library is mirrored.');
	const records = personalRecords(60).filter((r) => r.exercise_template_id === params.id);
	return { card, records };
}
