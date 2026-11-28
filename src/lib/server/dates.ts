// [AI ASSISTED CODE]
// Hevy sends instants like `2026-11-26T07:21:04+00:00`. We store the instant and a
// user-local calendar date so "week" grouping matches what the user sees in the app.

/** Calendar date (YYYY-MM-DD) of an instant, in the given IANA timezone. */
export function localDate(iso: string, tz: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: tz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(d);
}

/** Monday-based week start for a calendar date. */
export function weekStart(dateStr: string): string {
	const [y, m, d] = dateStr.split('-').map(Number);
	const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
	const day = dt.getUTCDay(); // 0 = Sun
	const shift = day === 0 ? -6 : 1 - day;
	dt.setUTCDate(dt.getUTCDate() + shift);
	return dt.toISOString().slice(0, 10);
}

export function addDays(dateStr: string, n: number): string {
	const [y, m, d] = dateStr.split('-').map(Number);
	const dt = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
	dt.setUTCDate(dt.getUTCDate() + n);
	return dt.toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
	const [ay, am, ad] = a.split('-').map(Number);
	const [by, bm, bd] = b.split('-').map(Number);
	return Math.round(
		(Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / (24 * 60 * 60 * 1000)
	);
}

/** Today's calendar date in the given timezone. */
export function todayIn(tz: string): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: tz,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date());
}

/**
 * Epley estimated 1RM: `w * (1 + r/30)`.
 * Null for bodyweight/duration sets and for reps > 20, where Epley diverges badly.
 * Must stay byte-identical in meaning to the SQL expression in analytics.ts.
 */
export function estimate1rm(weightKg: number | null, reps: number | null): number | null {
	if (weightKg === null || weightKg === undefined) return null;
	if (reps === null || reps === undefined || reps <= 0) return null;
	if (reps > 20) return null;
	return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

export function round1(n: number | null | undefined): number | null {
	if (n === null || n === undefined) return null;
	return Math.round(n * 10) / 10;
}
