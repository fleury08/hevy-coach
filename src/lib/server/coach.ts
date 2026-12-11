// [AI ASSISTED CODE]
// The coach: an OpenAI-compatible agent loop over the local training memory.
// Read-only tools drill into history; the one write path is `propose_routine`, which
// only creates a local draft. Pushing to Hevy stays a human action in the UI.
import { randomUUID } from 'node:crypto';
import { getDb, getSetting } from './db.js';
import { llmConfig } from './config.js';
import { buildMemoryPack } from './memory.js';
import * as A from './analytics.js';
import * as hevy from './hevy.js';
import { createDraft, type DraftRow } from './drafts.js';
import { streamChat, type ChatMessage, type ToolSpec } from './llm.js';

export type CoachEvent =
	| { type: 'delta'; text: string }
	| { type: 'tool'; name: string; args: unknown; summary: string }
	| { type: 'draft'; draft: DraftRow }
	| { type: 'usage'; prompt_tokens: number; completion_tokens: number }
	| { type: 'status'; text: string }
	| { type: 'done'; threadId: string; text: string; model: string };

// Many OpenAI-compatible endpoints emit only one tool call per turn, so the budget is rounds,
// not calls. 10 leaves room for a real draft: a few lookups, then propose_routine, then the prose.
const MAX_TOOL_ROUNDS = 10;

// ---------- threads ----------

export interface Thread {
	id: string;
	title: string;
	created_at: string;
	updated_at: string;
	model: string | null;
	messageCount: number;
}

export function listThreads(limit = 30): Thread[] {
	return getDb()
		.prepare(
			`SELECT t.id, t.title, t.created_at, t.updated_at, t.model,
			        (SELECT COUNT(*) FROM coach_messages m WHERE m.thread_id = t.id) AS messageCount
			 FROM coach_threads t ORDER BY t.updated_at DESC LIMIT ?`
		)
		.all(limit) as Thread[];
}

export function getThread(id: string): { thread: Thread; messages: StoredMessage[] } | null {
	const thread = getDb()
		.prepare(
			`SELECT t.id, t.title, t.created_at, t.updated_at, t.model,
			        (SELECT COUNT(*) FROM coach_messages m WHERE m.thread_id = t.id) AS messageCount
			 FROM coach_threads t WHERE t.id = ?`
		)
		.get(id) as Thread | undefined;
	if (!thread) return null;
	return { thread, messages: listMessages(id) };
}

export interface StoredMessage {
	id: number;
	role: string;
	content: string | null;
	tool_name: string | null;
	created_at: string;
}

function listMessages(threadId: string): StoredMessage[] {
	return getDb()
		.prepare(
			`SELECT id, role, content, tool_name, created_at FROM coach_messages
			 WHERE thread_id = ? ORDER BY id ASC`
		)
		.all(threadId) as StoredMessage[];
}

function ensureThread(threadId: string | null, firstUserMessage: string): string {
	const db = getDb();
	if (threadId) {
		const exists = db.prepare('SELECT id FROM coach_threads WHERE id = ?').get(threadId);
		if (exists) return threadId as string;
	}
	const id = randomUUID();
	const now = new Date().toISOString();
	const title = firstUserMessage.trim().slice(0, 60) || 'New conversation';
	db.prepare(
		'INSERT INTO coach_threads (id, title, created_at, updated_at, model) VALUES (?, ?, ?, ?, ?)'
	).run(id, title, now, now, llmConfig().model);
	return id;
}

function addMessage(threadId: string, role: string, content: string | null, toolName: string | null = null): void {
	getDb()
		.prepare(
			`INSERT INTO coach_messages (thread_id, role, content, tool_name, created_at) VALUES (?, ?, ?, ?, ?)`
		)
		.run(threadId, role, content, toolName, new Date().toISOString());
	getDb().prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(
		new Date().toISOString(),
		threadId
	);
}

// [AI - BEGIN] Returns false when the id was not there, so the API can answer 404
// instead of claiming success for a thread that never existed.
export function deleteThread(id: string): boolean {
	return getDb().prepare('DELETE FROM coach_threads WHERE id = ?').run(id).changes > 0;
}
// [AI - END]

/** Reads one message, scoped to its thread so an id from another thread is useless. */
export function getMessage(threadId: string, messageId: number): StoredMessage | null {
	const row = getDb()
		.prepare(
			'SELECT id, role, content, tool_name, created_at FROM coach_messages WHERE thread_id = ? AND id = ?'
		)
		.get(threadId, messageId) as StoredMessage | undefined;
	return row ?? null;
}

/**
 * Rewrites a message. Editing the first user message renames the thread, otherwise the sidebar
 * keeps showing a title that no longer exists in the transcript.
 */
export function editMessage(threadId: string, messageId: number, content: string): StoredMessage | null {
	const message = getMessage(threadId, messageId);
	if (!message) return null;
	const now = new Date().toISOString();
	getDb().prepare('UPDATE coach_messages SET content = ? WHERE id = ?').run(content, messageId);
	if (message.role === 'user') {
		const first = getDb()
			.prepare(
				`SELECT id FROM coach_messages WHERE thread_id = ? AND role = 'user' ORDER BY id ASC LIMIT 1`
			)
			.get(threadId) as { id: number } | undefined;
		if (first?.id === messageId) {
			getDb()
				.prepare('UPDATE coach_threads SET title = ?, updated_at = ? WHERE id = ?')
				.run(content.slice(0, 60) || 'New conversation', now, threadId);
		}
	}
	getDb().prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?').run(now, threadId);
	return getMessage(threadId, messageId);
}

/** Deletes a message and everything after it — the conversation branches from there. */
export function deleteFromMessage(threadId: string, messageId: number): number {
	if (!getMessage(threadId, messageId)) return 0;
	const { changes } = getDb()
		.prepare('DELETE FROM coach_messages WHERE thread_id = ? AND id >= ?')
		.run(threadId, messageId);
	getDb()
		.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?')
		.run(new Date().toISOString(), threadId);
	return changes;
}

/** Keeps a message and drops everything after it. This is what "resend" does before re-running. */
export function truncateAfter(threadId: string, messageId: number): number {
	if (!getMessage(threadId, messageId)) return 0;
	const { changes } = getDb()
		.prepare('DELETE FROM coach_messages WHERE thread_id = ? AND id > ?')
		.run(threadId, messageId);
	getDb()
		.prepare('UPDATE coach_threads SET updated_at = ? WHERE id = ?')
		.run(new Date().toISOString(), threadId);
	return changes;
}

// ---------- tools ----------

const TOOLS: ToolSpec[] = [
	{
		name: 'get_training_memory',
		description:
			'Refresh the full training-memory pack (athlete, weekly volume, muscle-group load, key lifts, recent sessions, notes). Already provided in the system prompt; call again only if you need current numbers.',
		parameters: { type: 'object', properties: {}, additionalProperties: false }
	},
	{
		name: 'list_sessions',
		description: 'List logged sessions, newest first, with duration, working sets and tonnage.',
		parameters: {
			type: 'object',
			properties: {
				limit: { type: 'integer', minimum: 1, maximum: 60, description: 'Default 20.' },
				since: { type: 'string', description: 'ISO date YYYY-MM-DD lower bound.' },
				until: { type: 'string', description: 'ISO date YYYY-MM-DD upper bound.' }
			}
		}
	},
	{
		name: 'get_session',
		description: 'Full set-by-set detail of one session, including your notes.',
		parameters: {
			type: 'object',
			properties: { workout_id: { type: 'string' } },
			required: ['workout_id']
		}
	},
	{
		name: 'get_exercise_progression',
		description:
			'Per-session progression for one exercise: top set, estimated 1RM (Epley), volume and average RPE. Use before prescribing load.',
		parameters: {
			type: 'object',
			properties: {
				exercise_template_id: { type: 'string' },
				limit: { type: 'integer', minimum: 2, maximum: 40, description: 'Sessions to return. Default 12.' }
			},
			required: ['exercise_template_id']
		}
	},
	{
		name: 'search_exercises',
		description:
			'Search the exercise library by title. Returns exercise_template_id values — required before proposing a routine. Every returned exercise_template_id is valid, including titles whose parentheses differ from your query; do not re-search the same words.',
		parameters: {
			type: 'object',
			properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } },
			required: ['query']
		}
	},
	{
		name: 'get_muscle_group_volume',
		description: 'Working sets per muscle group per week, plus days since last trained.',
		parameters: {
			type: 'object',
			properties: { weeks: { type: 'integer', minimum: 1, maximum: 26, description: 'Default 4.' } }
		}
	},
	{
		name: 'get_weekly_volume',
		description: 'Sessions, working sets, tonnage and average RPE per week.',
		parameters: {
			type: 'object',
			properties: { weeks: { type: 'integer', minimum: 1, maximum: 52, description: 'Default 12.' } }
		}
	},
	{
		name: 'get_personal_records',
		description: 'All-time best effective sets ranked by estimated 1RM.',
		parameters: {
			type: 'object',
			properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }
		}
	},
	{
		name: 'get_body_measurements',
		description: 'Bodyweight (and other measurements) history.',
		parameters: { type: 'object', properties: {} }
	},
	{
		name: 'get_live_exercise_history',
		description:
			'Fetch an exercise history straight from Hevy (live, not the local mirror). Use when the mirror looks stale.',
		parameters: {
			type: 'object',
			properties: { exercise_template_id: { type: 'string' } },
			required: ['exercise_template_id']
		}
	},
	{
		name: 'list_hevy_routines',
		description: 'Routines currently saved in the user Hevy account.',
		parameters: { type: 'object', properties: {} }
	},
	{
		name: 'propose_routine',
		description:
			'Save a routine proposal as a reviewable draft. It is NOT written to Hevy — the user approves it in the UI. Every exercise_template_id must come from search_exercises.',
		parameters: {
			type: 'object',
			properties: {
				title: { type: 'string' },
				rationale: {
					type: 'string',
					description: 'Why this program, referencing the logged history (progression, gaps, deload need).'
				},
				exercises: {
					type: 'array',
					items: {
						type: 'object',
						properties: {
							exercise_template_id: { type: 'string' },
							title: { type: 'string' },
							rest_seconds: { type: 'integer' },
							notes: { type: 'string', description: 'Coaching cue for this exercise.' },
							sets: {
								type: 'array',
								items: {
									type: 'object',
									properties: {
										type: { type: 'string', enum: ['normal', 'warmup', 'failure', 'dropset'] },
										weight_kg: { type: 'number' },
										reps: { type: 'integer' },
										rep_range: {
											type: 'object',
											properties: { start: { type: 'number' }, end: { type: 'number' } }
										},
										rpe_target: { type: 'number' }
									}
								}
							}
						},
						required: ['exercise_template_id', 'sets']
					}
				}
			},
			required: ['title', 'exercises']
		}
	}
];

function ok(payload: unknown): string {
	return JSON.stringify(payload);
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/** Two calls differing only in `limit` or letter case are the same question. */
function callKey(name: string, args: Record<string, unknown>): string {
	const parts = Object.entries(args)
		.filter(([key]) => key !== 'limit')
		.map(([key, value]) => `${key}=${typeof value === 'string' ? value.trim().toLowerCase() : String(value)}`)
		.sort();
	return `${name}(${parts.join(',')})`;
}

async function runTool(name: string, args: Record<string, unknown>): Promise<{ summary: string; payload: string; draft?: DraftRow }> {
	switch (name) {
		case 'get_training_memory':
			return { summary: 'memory pack refreshed', payload: buildMemoryPack().markdown };

		case 'list_sessions': {
			const limit = Number(args.limit ?? 20);
			const rows = A.recentSessions(limit, args.since as string | undefined);
			return {
				summary: `${rows.length} sessions`,
				payload: ok(
					rows.map((r) => ({
						id: r.id,
						date: r.start_date,
						title: r.title,
						minutes: r.duration_minutes,
						sets: r.working_sets,
						tonnage_kg: r.tonnage,
						rpe: r.rpe_avg,
						exercises: r.exercises
					}))
				)
			};
		}

		case 'get_session': {
			const s = A.sessionDetail(String(args.workout_id));
			if (!s) return { summary: 'session not found', payload: ok({ error: 'no such workout_id' }) };
			return {
				summary: `${s.start_date} — ${s.exerciseRows.length} exercises`,
				payload: ok({
					id: s.id,
					date: s.start_date,
					title: s.title,
					description: s.description,
					minutes: s.duration_minutes,
					sets: s.working_sets,
					tonnage_kg: s.tonnage,
					rpe: s.rpe_avg,
					exercises: s.exerciseRows
				})
			};
		}

		case 'get_exercise_progression': {
			const id = String(args.exercise_template_id);
			const pts = A.exerciseProgression(id, Number(args.limit ?? 12));
			const tpl = getDb()
				.prepare('SELECT title, primary_muscle_group, equipment FROM exercise_templates WHERE id = ?')
				.get(id) as { title: string; primary_muscle_group: string; equipment: string } | undefined;
			if (!pts.length)
				return { summary: 'no logged history for that exercise', payload: ok({ exercise: tpl?.title ?? id, history: [] }) };
			return {
				summary: `${tpl?.title ?? id}: ${pts.length} sessions, latest est 1RM ${pts[pts.length - 1].est_1rm_kg ?? '—'}`,
				payload: ok({
					exercise: tpl?.title ?? id,
					muscle_group: tpl?.primary_muscle_group ?? null,
					equipment: tpl?.equipment ?? null,
					history: pts
				})
			};
		}

		case 'search_exercises': {
			const rows = A.searchExercises(String(args.query ?? ''), Number(args.limit ?? 25));
			return {
				summary: `${rows.length} matches`,
				payload: ok(
					rows.map((r) => ({
						exercise_template_id: r.id,
						title: r.title,
						muscle_group: r.primary_muscle_group,
						equipment: r.equipment,
						sessions_logged: r.sessions,
						last_performed: r.last_performed
					}))
				)
			};
		}

		case 'get_muscle_group_volume': {
			const weeks = Number(args.weeks ?? 4);
			const rows = A.muscleGroupBalance(weeks);
			return {
				summary: `${rows.length} muscle groups over ${weeks} weeks`,
				payload: ok(rows.map((r) => ({ ...r, avgSetsPerWeek: r.avgSetsPerWeek })))
			};
		}

		case 'get_weekly_volume': {
			const weeks = Number(args.weeks ?? 12);
			return { summary: `${weeks} weeks`, payload: ok(A.weeklyVolumes(weeks)) };
		}

		case 'get_personal_records': {
			const rows = A.personalRecords(Number(args.limit ?? 20));
			return { summary: `${rows.length} records`, payload: ok(rows) };
		}

		case 'get_body_measurements': {
			const rows = getDb()
				.prepare('SELECT date, payload FROM body_measurements ORDER BY date ASC')
				.all() as Array<{ date: string; payload: string }>;
			const parsed = rows.map((r) => {
				try {
					return { date: r.date, ...(JSON.parse(r.payload) as object) };
				} catch {
					return { date: r.date };
				}
			});
			return { summary: `${parsed.length} measurements`, payload: ok(parsed) };
		}

		case 'get_live_exercise_history': {
			const id = String(args.exercise_template_id);
			const res = await hevy.getExerciseHistory(id, undefined, undefined, 50);
			const rows = res.exercise_history ?? [];
			return {
				summary: `${rows.length} live entries from Hevy`,
				payload: ok(
					rows.slice(-40).map((e) => ({
						date: e.workout_start_time.slice(0, 10),
						weight_kg: e.weight_kg,
						reps: e.reps,
						rpe: e.rpe,
						set_type: e.set_type
					}))
				)
			};
		}

		case 'list_hevy_routines': {
			const rows = getDb().prepare('SELECT id, title, folder_id, updated_at FROM routines ORDER BY updated_at DESC LIMIT 40').all() as Array<{
				id: string;
				title: string;
				folder_id: number | null;
				updated_at: string | null;
			}>;
			return { summary: `${rows.length} routines`, payload: ok(rows) };
		}

		case 'propose_routine': {
			// `__threadId` is injected by the loop for routing; it must not leak into the stored payload.
			const { __threadId, ...rest } = args as Record<string, unknown>;
			const input = rest as unknown as Parameters<typeof createDraft>[0];
			const threadId = (__threadId as string) ?? null;
			const result = createDraft(input, threadId);
			if (result.issues.length || !result.draft) {
				return {
					summary: 'draft rejected — fix these issues',
					payload: ok({ rejected: true, issues: result.issues })
				};
			}
			return {
				summary: `draft "${result.draft.title}" saved for review`,
				payload: ok({
					draft_id: result.draft.id,
					title: result.draft.title,
					exercises: result.draft.payload.exercises.map((e) => ({
						title: e.title ?? e.exercise_template_id,
						sets: (e.sets ?? []).length
					}))
				}),
				draft: result.draft
			};
		}

		default: {
			const known = TOOLS.map((t) => t.name).join(', ');
			return {
				summary: `unknown tool ${name}`,
				payload: ok({ error: `unknown tool ${name}. Available tools: ${known}` })
			};
		}
	}
}

// ---------- prompt ----------

export const SYSTEM_PROMPT_BASE = `You are a strength-training coach for this user. Your knowledge of them is their logged Hevy history, provided as a TRAINING MEMORY pack below. That pack is the ground truth — never invent numbers.

Programming rules:
- Base every load recommendation on the logged top sets for that exact exercise. State the reference ("last time: 45 kg × 8, 3 sets").
- Prefer one variable at a time: load OR reps OR sets. Suggest +2.5 kg only when the last session's RPE was ≤ 8 or reps hit the top of the range.
- Weekly sets per muscle is the main volume lever. Typical hypertrophy range is ~10–20 sets per muscle per week; report the user's actual current number and move it deliberately, not by reflex.
- Respect recovery: if a muscle group has not been trained in >10 days, address why before adding volume. If load dropped for 2+ consecutive sessions on a lift, consider fatigue or a technique issue rather than pushing harder.
- Keep the exercise order and superset structure the user already uses unless they ask otherwise.
- Only prescribe exercises the user has access to. The first column of KEY MOVEMENTS in the memory pack holds valid exercise_template_id values — use those directly. Call search_exercises only for an exercise that is not listed there, never invent ids, and never re-run a lookup with reworded arguments.
- When you propose a program, call propose_routine with concrete sets (weight_kg and reps, or rep_range) so the user can review and push it to Hevy. Describing the program in prose without calling propose_routine is not enough.

Style:
- Be direct and specific. Numbers, not adjectives.
- Short sections with headers. No filler openings ("Great question") and no disclaimers.
- If the history is too thin to answer something, say exactly what is missing.
- Weights are kilograms unless the memory pack says otherwise.`;

export function systemPrompt(): string {
	const pack = buildMemoryPack();
	// A prompt saved in Settings replaces the base instructions; the training memory
	// pack is always appended so the coach stays grounded in the logged history.
	const base = getSetting('coach_prompt')?.trim() || SYSTEM_PROMPT_BASE;
	return `${base}\n\n---\n# TRAINING MEMORY (generated ${pack.generatedAt})\n\n${pack.markdown}`;
}

// ---------- loop ----------

export interface CoachOptions {
	threadId?: string | null;
	message: string;
	/**
	 * Id of an existing user message to re-run. Nothing is appended: that message is kept (and
	 * rewritten if `message` differs), everything after it is dropped, and the turn is regenerated.
	 */
	regenerateFrom?: number | null;
	signal?: AbortSignal;
}

export async function* runCoach(opts: CoachOptions): AsyncGenerator<CoachEvent> {
	const cfg = llmConfig();
	const threadId = ensureThread(opts.threadId ?? null, opts.message);

	const text = opts.message.trim();
	if (opts.regenerateFrom !== null && opts.regenerateFrom !== undefined) {
		const target = getMessage(threadId, opts.regenerateFrom);
		if (!target || target.role !== 'user')
			throw new Error('Cannot re-run the conversation from that message.');
		if (text && text !== target.content) editMessage(threadId, opts.regenerateFrom, text);
		truncateAfter(threadId, opts.regenerateFrom);
	} else {
		addMessage(threadId, 'user', text);
	}

	const history = listMessages(threadId).filter((m) => m.role === 'user' || (m.role === 'assistant' && m.content));
	const textHistory = (): ChatMessage[] =>
		history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

	const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt() }, ...textHistory()];

	let assistantText = '';
	let rounds = 0;
	let lastError: string | null = null;
	// Models re-issue near-identical lookups (`limit` nudges, letter case); replaying them only
	// burns a round, so the earlier payload is handed back with a directive to move on.
	const callLog = new Map<string, string>();
	// Tool results flattened to text so the last-resort round can run without tool-call history.
	const toolLog: string[] = [];

	while (rounds < MAX_TOOL_ROUNDS) {
		rounds += 1;
		let roundText = '';
		const toolCalls: Array<{ id: string; name: string; args: unknown }> = [];

		try {
			for await (const ev of streamChat(cfg, messages, TOOLS, {
				signal: opts.signal,
				temperature: 0.3,
				// Reasoning models spend part of the completion budget on hidden reasoning tokens,
				// so a small cap truncates the visible answer.
				maxTokens: 4000,
				allowToolFallback: true
			})) {
				if (ev.type === 'delta') {
					roundText += ev.text;
					yield { type: 'delta', text: ev.text };
				} else if (ev.type === 'tool_call') {
					toolCalls.push({ id: ev.id, name: ev.name, args: ev.args });
				} else if (ev.type === 'usage') {
					yield { type: 'usage', prompt_tokens: ev.prompt_tokens, completion_tokens: ev.completion_tokens };
				} else if (ev.type === 'retry_without_tools') {
					yield { type: 'status', text: 'This model does not support tool calls — answering from the memory pack only.' };
				}
			}
		} catch (err) {
			// A broken tool turn must not cost the user the answer.
			lastError = err instanceof Error ? err.message : String(err);
			yield { type: 'status', text: 'Model turn failed — answering from what was gathered.' };
			break;
		}

		if (roundText) assistantText += (assistantText ? '\n\n' : '') + roundText;
		if (!toolCalls.length) break;

		if (rounds === MAX_TOOL_ROUNDS) {
			yield { type: 'status', text: 'Tool limit reached — answering with what was gathered.' };
			break;
		}

		// Echo the assistant turn exactly as the API expects it back.
		messages.push({
			role: 'assistant',
			content: roundText || null,
			tool_calls: toolCalls.map((c) => ({
				id: c.id,
				type: 'function',
				function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) }
			}))
		});

		for (const call of toolCalls) {
			const key = callKey(call.name, (call.args ?? {}) as Record<string, unknown>);
			const previous = callLog.get(key);
			if (previous) {
				yield { type: 'tool', name: call.name, args: call.args, summary: 'repeat — earlier result reused' };
				messages.push({
					role: 'tool',
					content: ok({
						already_answered: true,
						note: `You already ran ${call.name} with the same question. Use these values; do not search again. Call propose_routine or answer the user now.`,
						results: parseJson(previous)
					}),
					tool_call_id: call.id
				});
				continue;
			}
			yield { type: 'tool', name: call.name, args: call.args, summary: 'running…' };
			const toolArgs = { ...(call.args as Record<string, unknown>), __threadId: threadId };
			let result: Awaited<ReturnType<typeof runTool>>;
			try {
				result = await runTool(call.name, toolArgs);
			} catch (err) {
				result = {
					summary: 'tool failed',
					payload: ok({ error: err instanceof Error ? err.message : String(err) })
				};
			}
			yield { type: 'tool', name: call.name, args: call.args, summary: result.summary };
			if (result.draft) yield { type: 'draft', draft: result.draft };
			messages.push({ role: 'tool', content: result.payload, tool_call_id: call.id });
			callLog.set(key, result.payload);
			toolLog.push(`${call.name}(${JSON.stringify(call.args ?? {})}) → ${result.payload.slice(0, 1200)}`);
		}
	}

	// Last resort: tools and tool-call history are dropped. Several local chat templates fail to
	// render a turn once the model wants another tool call, so a plain request still gets an answer.
	if (!assistantText) {
		const prose: ChatMessage[] = [{ role: 'system', content: systemPrompt() }, ...textHistory()];
		if (toolLog.length) {
			prose.push({
				role: 'user',
				content:
					`# TOOL RESULTS\n${toolLog.join('\n')}\n\n` +
					'Answer the question above in prose using these results. Do not call tools.'
			});
		}
		try {
			for await (const ev of streamChat(cfg, prose, undefined, {
				signal: opts.signal,
				temperature: 0.3,
				maxTokens: 4000
			})) {
				if (ev.type === 'delta') {
					assistantText += ev.text;
					yield { type: 'delta', text: ev.text };
				} else if (ev.type === 'usage') {
					yield { type: 'usage', prompt_tokens: ev.prompt_tokens, completion_tokens: ev.completion_tokens };
				}
			}
		} catch (err) {
			throw new Error(lastError ?? (err instanceof Error ? err.message : String(err)));
		}
	}

	if (!assistantText) throw new Error(lastError ?? 'The model returned no answer.');

	addMessage(threadId, 'assistant', assistantText);
	getDb().prepare('UPDATE coach_threads SET model = ? WHERE id = ?').run(cfg.model, threadId);
	yield { type: 'done', threadId, text: assistantText, model: cfg.model };
}
