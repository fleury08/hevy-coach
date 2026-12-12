// [AI - BEGIN]
// QOL quick win #10: `GET /api/export` downloads the whole mirror as a local backup.
// JSON is the faithful dump (including hidden rows and coach threads); CSV is the flat
// set-level table. API keys are excluded server-side — see SECRET_SETTINGS.
import { badRequest, errorResponse } from '#lib/server/http.js';
import { mirrorExportCSV, mirrorExportJSON } from '#lib/server/export.js';

export const prerender = false;

export function GET({ url }: { url: URL }): Response {
	const format = (url.searchParams.get('format') ?? 'json').toLowerCase();
	if (format !== 'json' && format !== 'csv')
		return badRequest('format must be "json" or "csv".');

	try {
		const stamp = new Date().toISOString().slice(0, 10);
		const filename = `hevy-mirror-${stamp}.${format}`;
		const body = format === 'csv' ? mirrorExportCSV() : JSON.stringify(mirrorExportJSON(), null, 2);
		return new Response(body, {
			headers: {
				'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
				'content-disposition': `attachment; filename="${filename}"`,
				// A backup of private training data must not sit in a shared cache.
				'cache-control': 'no-store'
			}
		});
	} catch (err) {
		return errorResponse(err);
	}
}
// [AI - END]
