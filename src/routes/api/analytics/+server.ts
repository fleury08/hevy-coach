// [AI ASSISTED CODE]
import { errorResponse, json } from '#lib/server/http.js';
import { overview, weeklyVolumes, muscleGroupBalance, personalRecords } from '#lib/server/analytics.js';

export const prerender = false;

export function GET({ url }: { url: URL }) {
	try {
		const weeks = Math.min(52, Math.max(2, Number(url.searchParams.get('weeks') ?? 12)));
		const balanceWeeks = Math.min(26, Math.max(1, Number(url.searchParams.get('balanceWeeks') ?? 4)));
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
