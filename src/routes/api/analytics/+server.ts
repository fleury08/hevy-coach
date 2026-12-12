// [AI ASSISTED CODE]
import { errorResponse, intParam, json } from '#lib/server/http.js';
import { overview, weeklyVolumes, muscleGroupBalance, personalRecords } from '#lib/server/analytics.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		// [AI - BEGIN] intParam falls back instead of producing NaN, which broke the date maths
		const weeks = intParam(url, 'weeks', 12, 2, 52);
		const balanceWeeks = intParam(url, 'balanceWeeks', 4, 1, 26);
		// [AI - END]
		return json({
			overview: overview(),
			weekly: weeklyVolumes(weeks),
			muscleBalance: muscleGroupBalance(balanceWeeks),
			records: personalRecords(12)
		});
	} catch (err) {
		return errorResponse(err);
	}
}
