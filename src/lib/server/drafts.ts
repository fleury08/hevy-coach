// [AI ASSISTED CODE]
// Routine drafts: the coach proposes, the human approves, only then do we write to Hevy.
import { randomUUID } from 'node:crypto';
import { getDb } from './db.js';
import * as hevy from './hevy.js';
import type { HevyCreateRoutineBody, HevyCreateRoutineExercise, SetType } from '#lib/types.js';

export interface DraftSet {
	type?: SetType;
	weight_kg?: number | null;
	reps?: number | null;
	rep_range?: { start: number; end: number } | null;
	rest_seconds?: number | null;
	notes?: string | null;
	distance_meters?: number | null;
	duration_seconds?: number | null;
}

export interface DraftExercise {
	exercise_template_id: string;
	title?: string;
	sets?: DraftSet[];
	rest_seconds?: number | null;
	notes?: string | null;
	superset_id?: number | null;
}

export interface DraftInput {
	title: string;
	exercises: DraftExercise[];
	rationale?: string;
	folder_id?: number | null;
}

export interface DraftRow {
	id: string;
	title: string;
	status: 'pending' | 'pushed' | 'discarded';
	rationale: string | null;
	hevy_routine_id: string | null;
	/** Hidden drafts stay in the database for history but drop out of the UI lists. */
	hidden: boolean;
	created_at: string;
	pushed_at: string | null;
	payload: DraftInput;
}

export interface ValidationIssue {
	exercise_template_id: string;
	message: string;
}

/** Rejects unknown template ids so the model can search the library instead of inventing them. */
export function validateDraft(input: DraftInput): ValidationIssue[] {
	const issues: ValidationIssue[] = [];
	if (!input.title?.trim()) issues.push({ exercise_template_id: '', message: 'title is required' });
	if (!Array.isArray(input.exercises) || input.exercises.length === 0)
		issues.push({ exercise_template_id: '', message: 'at least one exercise is required' });

	const db = getDb();
	const lookup = db.prepare('SELECT id, title FROM exercise_templates WHERE id = ?');
	for (const ex of input.exercises ?? []) {
		if (!ex?.exercise_template_id) {
			issues.push({ exercise_template_id: '', message: 'exercise is missing exercise_template_id' });
			continue;
		}
		const row = lookup.get(ex.exercise_template_id) as { id: string; title: string } | undefined;
		if (!row) {
			issues.push({
				exercise_template_id: ex.exercise_template_id,
				message: `unknown exercise_template_id "${ex.exercise_template_id}" — call search_exercises first and use an id from its result`
			});
			continue;
		}
		if (!ex.title) ex.title = row.title;
		const sets = ex.sets ?? [];
		if (sets.length === 0)
			issues.push({ exercise_template_id: ex.exercise_template_id, message: `${row.title} has no sets` });
		for (const s of sets) {
			const hasReps = s.reps !== null && s.reps !== undefined;
			const hasRange = s.rep_range && s.rep_range.start >= 1;
			const hasDuration = s.duration_seconds !== null && s.duration_seconds !== undefined;
			const hasDistance = s.distance_meters !== null && s.distance_meters !== undefined;
			if (!hasReps && !hasRange && !hasDuration && !hasDistance) {
				issues.push({
					exercise_template_id: ex.exercise_template_id,
					message: `${row.title}: every set needs reps, rep_range, duration_seconds or distance_meters`
				});
				break;
			}
		}
	}
	return issues;
}

export function createDraft(input: DraftInput, threadId: string | null): { draft: DraftRow | null; issues: ValidationIssue[] } {
	const issues = validateDraft(input);
	if (issues.length) return { draft: null, issues };
	const db = getDb();
	const id = randomUUID();
	const now = new Date().toISOString();
	db.prepare(
		`INSERT INTO routine_drafts (id, thread_id, title, payload, rationale, status, created_at)
		 VALUES (?, ?, ?, ?, ?, 'pending', ?)`
	).run(id, threadId, input.title.trim(), JSON.stringify(input), input.rationale ?? null, now);
	return { draft: getDraft(id) as DraftRow, issues: [] };
}

type DraftSqlRow = {
	id: string;
	title: string;
	status: 'pending' | 'pushed' | 'discarded';
	rationale: string | null;
	hevy_routine_id: string | null;
	hidden: number | null;
	created_at: string;
	pushed_at: string | null;
	payload: string;
};

const DRAFT_COLUMNS = `id, title, status, rationale, hevy_routine_id, hidden, created_at, pushed_at, payload`;

function toDraftRow(row: DraftSqlRow): DraftRow {
	let payload: DraftInput;
	try {
		payload = JSON.parse(row.payload) as DraftInput;
	} catch {
		payload = { title: row.title, exercises: [] };
	}
	return { ...row, hidden: row.hidden === 1, payload };
}

export function getDraft(id: string): DraftRow | null {
	const row = getDb()
		.prepare(`SELECT ${DRAFT_COLUMNS} FROM routine_drafts WHERE id = ?`)
		.get(id) as DraftSqlRow | undefined;
	return row ? toDraftRow(row) : null;
}

export interface ListOptions {
	limit?: number;
	/** `visible` (default) skips hidden drafts; `hidden` lists only the ones tucked away. */
	visibility?: 'visible' | 'hidden';
}

export function listDrafts(limitOrOptions: number | ListOptions = 30): DraftRow[] {
	const options: ListOptions =
		typeof limitOrOptions === 'number' ? { limit: limitOrOptions } : limitOrOptions;
	const limit = options.limit ?? 30;
	const hidden = options.visibility === 'hidden' ? 1 : 0;
	const rows = getDb()
		.prepare(
			`SELECT ${DRAFT_COLUMNS} FROM routine_drafts WHERE hidden = ?
			 ORDER BY created_at DESC LIMIT ?`
		)
		.all(hidden, limit) as DraftSqlRow[];
	return rows.map(toDraftRow);
}

export function discardDraft(id: string): boolean {
	const res = getDb()
		.prepare(`UPDATE routine_drafts SET status = 'discarded' WHERE id = ? AND status != 'pushed'`)
		.run(id);
	return res.changes > 0;
}

// [AI - BEGIN]
/** Hides or shows a draft in the UI; the draft's status is left untouched. */
export function setDraftHidden(id: string, hidden: boolean): DraftRow | null {
	const res = getDb()
		.prepare(`UPDATE routine_drafts SET hidden = ? WHERE id = ?`)
		.run(hidden ? 1 : 0, id);
	return res.changes > 0 ? getDraft(id) : null;
}

/**
 * Deletes the local draft row for good. A pushed draft is not touched in Hevy — that routine
 * lives in the account and is managed from Hevy itself.
 */
export function deleteDraft(id: string): boolean {
	const res = getDb().prepare(`DELETE FROM routine_drafts WHERE id = ?`).run(id);
	return res.changes > 0;
}
// [AI - END]

function toHevyBody(input: DraftInput): HevyCreateRoutineBody {
	const exercises: HevyCreateRoutineExercise[] = (input.exercises ?? []).map((ex) => ({
		exercise_template_id: ex.exercise_template_id,
		superset_id: ex.superset_id ?? null,
		rest_seconds: ex.rest_seconds ?? null,
		notes: ex.notes ?? null,
		sets: (ex.sets ?? []).map((s) => ({
			type: s.type ?? 'normal',
			weight_kg: s.weight_kg ?? null,
			reps: s.reps ?? null,
			rep_range: s.rep_range ?? null,
			distance_meters: s.distance_meters ?? null,
			duration_seconds: s.duration_seconds ?? null,
			custom_metric: null
		}))
	}));
	return {
		routine: {
			title: input.title,
			folder_id: input.folder_id ?? null,
			notes: input.rationale ?? undefined,
			exercises
		}
	};
}

// [AI - BEGIN]
/** Free Hevy plans cap at 4 routines; routines inside program folders don't count. */
export const FREE_ROUTINE_LIMIT = 4;

/**
 * Live check of the account's routine slot. The public API has no delete for routines and
 * answers POST /v1/routines with a raw 403 routine-limit-exceeded on free plans, so we
 * count first and fail with an actionable message instead. Pro accounts are unlimited.
 */
export async function routineLimitStatus(): Promise<{ isPro: boolean; count: number; limit: number | null }> {
	const info = await hevy.getUserInfo();
	if (info.data.is_pro) return { isPro: true, count: 0, limit: null };
	let page = 1;
	let count = 0;
	for (;;) {
		const res = await hevy.listRoutines(page, hevy.MAX_PAGE);
		count += (res.routines ?? []).filter((r) => r.folder_id === null || r.folder_id === undefined).length;
		if (page >= res.page_count) break;
		page += 1;
	}
	return { isPro: false, count, limit: FREE_ROUTINE_LIMIT };
}
// [AI - END]

// [AI - BEGIN]
// The free-plan slot check and the POST are two separate round-trips, so two pushes
// fired within milliseconds could both pass the check. A promise-chain mutex keeps
// pushes sequential inside this single-process server.
let pushChain: Promise<void> = Promise.resolve();

function withPushLock<T>(fn: () => Promise<T>): Promise<T> {
	const run = pushChain.then(fn, fn);
	pushChain = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}
// [AI - END]

/**
 * Writes the draft into the user's Hevy account and records the resulting routine id.
 * Serialised against other pushes so the routine-slot check cannot be raced.
 */
export function pushDraftToHevy(id: string): Promise<{ routineId: string; title: string }> {
	// [AI - BEGIN] whole body runs under the push lock
	return withPushLock(async () => {
		const draft = getDraft(id);
		if (!draft) throw new Error('Draft not found.');
		if (draft.status === 'pushed')
			return { routineId: draft.hevy_routine_id as string, title: draft.title };

		const issues = validateDraft(draft.payload);
		if (issues.length) throw new Error(`Draft is invalid: ${issues.map((i) => i.message).join('; ')}`);

		const slot = await routineLimitStatus();
		if (slot.limit !== null && slot.count >= slot.limit) {
			throw new hevy.HevyError(
				409,
				`Free Hevy plan allows up to ${slot.limit} routines and this account already has ${slot.count}. ` +
					'Delete one in the Hevy app (Workout tab → ⋯ → Delete Routine) — the public API cannot delete routines — or upgrade to Hevy Pro.',
				'routine-limit'
			);
		}

		const created = await hevy.createRoutine(toHevyBody(draft.payload));
		getDb()
			.prepare(
				`UPDATE routine_drafts SET status = 'pushed', hevy_routine_id = ?, pushed_at = ? WHERE id = ?`
			)
			.run(created.routine.id, new Date().toISOString(), id);
		return { routineId: created.routine.id, title: created.routine.title };
	});
	// [AI - END]
}
