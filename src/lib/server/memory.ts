// [AI ASSISTED CODE]
// Turns the SQLite mirror into a compact "training memory" the LLM can reason over.
// Design goal: keep it under ~2k tokens while preserving the signals that actually
// drive programming — weekly set counts per muscle, load progression, RPE, gaps.
import { getDb, getMeta } from './db.js';
import { timezone } from './config.js';
import { addDays, daysBetween, localDate, round1, todayIn } from './dates.js';
import * as A from './analytics.js';

export interface MemoryPack {
	markdown: string;
	generatedAt: string;
	staleDays: number | null;
}

function fmtKg(n: number | null | undefined): string {
	if (n === null || n === undefined) return '—';
	return `${round1(n)} kg`;
}

function trend(delta: number | null): string {
	if (delta === null) return 'new';
	if (delta > 0.5) return `+${round1(delta)} kg`;
	if (delta < -0.5) return `${round1(delta)} kg`;
	return 'steady';
}

export function buildMemoryPack(): MemoryPack {
	const tz = timezone();
	const today = todayIn(tz);
	const lines: string[] = [];

	const ov = A.overview();
	const name = getMeta('display_name') ?? getMeta('username') ?? 'unknown athlete';
	const unit = getMeta('weight_unit') ?? 'kg';
	const lastSync = getMeta('last_sync_at');
	// [AI - BEGIN] Calendar-day difference, both sides in the user's timezone. Comparing
	// UTC midnight against the sync instant used to round an evening sync down to 0 days.
	const staleDays = lastSync ? daysBetween(localDate(lastSync, tz), today) : null;
	// [AI - END]

	// ---- 1. Athlete ----
	lines.push('# ATHLETE');
	lines.push(
		`- ${name} (Hevy @${getMeta('username') ?? '?'}) · units ${unit} · timezone ${tz}`
	);
	lines.push(
		`- Training window: ${ov.firstWorkout ?? '—'} → ${ov.lastWorkout ?? '—'} (${ov.workouts} sessions recorded)`
	);
	const bw = A.bodyweightSeries(8).filter((b) => b.weight_kg !== null);
	if (bw.length) {
		const first = bw[0];
		const last = bw[bw.length - 1];
		const delta = round1((last.weight_kg ?? 0) - (first.weight_kg ?? 0)) ?? 0;
		lines.push(
			`- Bodyweight: ${fmtKg(last.weight_kg)} on ${last.date}` +
				(bw.length > 1
					? ` (from ${fmtKg(first.weight_kg)} on ${first.date}, ${delta > 0 ? '+' : ''}${delta} kg)`
					: '')
		);
	}

	// ---- 2. Recent volume ----
	const weeks = A.weeklyVolumes(6);
	lines.push('');
	lines.push('# RECENT VOLUME (last 6 weeks, Monday-start)');
	lines.push('| week | sessions | working sets | tonnage kg | avg RPE |');
	lines.push('|---|---|---|---|---|');
	for (const w of weeks) {
		lines.push(
			`| ${w.week_start} | ${w.sessions} | ${w.working_sets} | ${Math.round(w.tonnage)} | ${w.avg_rpe ?? '—'} |`
		);
	}
	const recent = weeks.slice(-3);
	const prior = weeks.slice(0, -3);
	const recentSets = recent.reduce((a, b) => a + b.working_sets, 0);
	const priorSets = prior.reduce((a, b) => a + b.working_sets, 0);
	if (priorSets > 0) {
		const pct = Math.round(((recentSets - priorSets) / priorSets) * 100);
		lines.push(
			`- Volume trend: ${recentSets} sets in last 3 weeks vs ${priorSets} in the 3 before (${pct > 0 ? '+' : ''}${pct}%)`
		);
	}
	const rpes = weeks.filter((w) => w.avg_rpe !== null).slice(-3).map((w) => w.avg_rpe as number);
	if (rpes.length >= 2) {
		lines.push(`- RPE trend: ${rpes.join(' → ')} (rising RPE at flat load = fatigue or staleness)`);
	}

	// ---- 3. Muscle group load ----
	const balance = A.muscleGroupBalance(4);
	lines.push('');
	lines.push('# MUSCLE GROUP LOAD (last 4 weeks)');
	lines.push('| muscle | sets/wk | this week | sessions | days since |');
	lines.push('|---|---|---|---|---|');
	for (const b of balance.slice(0, 20)) {
		lines.push(
			`| ${b.muscle_group} | ${b.avgSetsPerWeek} | ${b.setsThisWeek} | ${b.sessionsLast4w} | ${b.daysSince ?? 'never'} |`
		);
	}
	const neglected = balance.filter((b) => (b.daysSince ?? 999) > 10 && b.muscle_group !== 'unknown');
	if (neglected.length) {
		lines.push(
			`- Possibly neglected: ${neglected
				.slice(0, 6)
				.map((b) => `${b.muscle_group} (${b.daysSince}d)`)
				.join(', ')}`
		);
	}

	// ---- 4. Key movements ----
	const summaries = A.exerciseSummaries({ limit: 25 }).filter((e) => e.sessions >= 2);
	lines.push('');
	lines.push('# KEY MOVEMENTS (most frequent / recent, last load + estimated 1RM)');
	// The id column is deliberate: models otherwise burn tool rounds searching for ids they already have.
	lines.push('| id | exercise | muscle | last | est 1RM | trend | sessions | last done |');
	lines.push('|---|---|---|---|---|---|---|---|');
	for (const e of summaries) {
		const delta =
			e.est_1rm_kg !== null && e.prev_1rm_kg !== null ? e.est_1rm_kg - e.prev_1rm_kg : null;
		const last =
			e.last_weight_kg !== null
				? `${fmtKg(e.last_weight_kg)} × ${e.last_reps ?? '?'}`
				: '—';
		lines.push(
			`| ${e.exercise_template_id} | ${e.title} | ${e.primary_muscle_group ?? '—'} | ${last} | ${fmtKg(e.est_1rm_kg)} | ${trend(delta)} | ${e.sessions} | ${e.last_performed ?? '—'} |`
		);
	}

	// ---- 5. Recent sessions ----
	const sessions = A.recentSessions(6);
	lines.push('');
	lines.push('# LAST SESSIONS');
	for (const s of sessions) {
		const detail = A.sessionDetail(s.id);
		if (!detail) continue;
		const top = detail.exerciseRows
			.slice(0, 4)
			.map((e) => {
				const loaded = e.sets.filter((x) => x.type !== 'warmup' && x.weight_kg !== null);
				const load = loaded.length
					? `${fmtKg(Math.max(...loaded.map((x) => x.weight_kg as number)))} × ${loaded[loaded.length - 1].reps ?? '?'} (top set, ${loaded.length} sets)`
					: `${e.sets.filter((x) => x.type !== 'warmup').length} sets`;
				return `${e.title}: ${load}`;
			})
			.join('; ');
		lines.push(
			`- ${s.start_date} "${s.title}" · ${s.duration_minutes} min · ${s.working_sets} sets · ${Math.round(s.tonnage)} kg · RPE ${s.rpe_avg ?? '—'} · ${top}`
		);
	}

	// ---- 6. Qualitative notes ----
	const notes = recentNotes(12);
	if (notes.length) {
		lines.push('');
		lines.push('# NOTES FROM RECENT SESSIONS (your own comments)');
		for (const n of notes) lines.push(`- ${n.date} ${n.exercise}: ${n.note}`);
	}

	// ---- 7. Cadence / freshness ----
	lines.push('');
	lines.push('# CADENCE & DATA STATE');
	lines.push(`- Sessions last 7 days: ${ov.sessionsLast7d}; last 28 days: ${ov.sessionsLast28d}`);
	lines.push(
		`- Average session: ${ov.avgDurationMinutes} min, ${ov.avgSetsPerSession} working sets`
	);
	lines.push(
		`- Days since last session: ${ov.gapDays ?? '—'}; consecutive training days: ${ov.streakDays}`
	);
	lines.push(
		`- Mirror synced: ${lastSync ?? 'never'}${staleDays !== null ? ` (${staleDays} day${staleDays === 1 ? '' : 's'} ago)` : ''}`
	);
	if (staleDays !== null && staleDays > 1) {
		lines.push('- WARNING: the mirror is stale. Ask the user to sync before planning precisely.');
	}
	if (ov.workouts === 0) {
		lines.push('- WARNING: no workouts in the mirror yet. Run a sync before planning.');
	}

	return {
		markdown: lines.join('\n'),
		generatedAt: new Date().toISOString(),
		staleDays
	};
}

/** Your own exercise notes, newest first — qualitative memory the numbers miss. */
export function recentNotes(limit = 12): Array<{ date: string; exercise: string; note: string }> {
	const since = addDays(todayIn(timezone()), -60);
	return getDb()
		.prepare(
			`SELECT w.start_date AS date, ex.title AS exercise, ex.notes AS note
			 FROM workout_exercises ex
			 JOIN workouts w ON w.id = ex.workout_id
			 WHERE ex.notes IS NOT NULL AND TRIM(ex.notes) != '' AND w.start_date >= ?
			 ORDER BY w.start_date DESC, ex.pos ASC
			 LIMIT ?`
		)
		.all(since, limit) as Array<{ date: string; exercise: string; note: string }>;
}
