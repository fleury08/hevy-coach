// [AI ASSISTED CODE]
// Hevy Public API client. Runs server-side only: the api-key header is added here and
// never included in any response sent to the browser.
// Spec: https://developers.hevy.com/openapi.json
import { hevyKey } from './config.js';

const BASE = 'https://api.hevyapp.com';

/** Hevy caps pageSize at 10 for workouts/routines/folders/measurements, 100 for templates. */
export const MAX_PAGE = 10;
export const MAX_TEMPLATE_PAGE = 100;

export class HevyError extends Error {
	readonly status: number;
	readonly code: string;
	constructor(status: number, message: string, code = 'error') {
		super(message);
		this.name = 'HevyError';
		this.status = status;
		this.code = code;
	}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface RequestOptions {
	query?: Record<string, string | number | undefined>;
	body?: unknown;
	method?: 'GET' | 'POST' | 'PUT';
	/** Minimum gap before this request fires, to stay polite with Hevy's public limits. */
	throttleMs?: number;
}

let lastRequestAt = 0;

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
	if (opts.throttleMs) {
		const wait = lastRequestAt + opts.throttleMs - Date.now();
		if (wait > 0) await sleep(wait);
	}
	lastRequestAt = Date.now();

	const url = new URL(BASE + path);
	for (const [k, v] of Object.entries(opts.query ?? {})) {
		if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
	}

	const maxAttempts = 3;
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		const res = await fetch(url, {
			method: opts.method ?? 'GET',
			headers: {
				'api-key': hevyKey(),
				accept: 'application/json',
				...(opts.body !== undefined ? { 'content-type': 'application/json' } : {})
			},
			body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
			signal: AbortSignal.timeout(30_000)
		});

		if (res.status === 429) {
			const retryAfter = Number(res.headers.get('retry-after')) || 2;
			if (attempt === maxAttempts)
				throw new HevyError(429, 'Hevy rate limit hit. Try again shortly.', 'rate-limit');
			await sleep(Math.min(retryAfter, 15) * 1000);
			continue;
		}

		if (res.status === 401 || res.status === 403) {
			const detail = await safeText(res);
			throw new HevyError(
				res.status,
				res.status === 401
					? 'Hevy rejected the API key. Check Settings → Hevy API key.'
					: `Hevy refused this request (Pro plan limits): ${detail}`,
				'auth'
			);
		}

		if (!res.ok) {
			const detail = await safeText(res);
			throw new HevyError(res.status, `Hevy ${res.status} on ${path}: ${detail}`, 'http');
		}

		if (res.status === 204) return undefined as T;
		const text = await res.text();
		if (!text) return undefined as T;
		try {
			return JSON.parse(text) as T;
		} catch {
			throw new HevyError(res.status, `Hevy returned non-JSON for ${path}`, 'bad-json');
		}
	}
	throw new HevyError(429, 'Hevy rate limit hit.', 'rate-limit');
}

async function safeText(res: Response): Promise<string> {
	try {
		return (await res.text()).slice(0, 300);
	} catch {
		return '(no body)';
	}
}

// ---------- endpoints ----------

import type {
	HevyWorkout,
	HevyWorkoutEvent,
	HevyExerciseTemplate,
	HevyRoutine,
	HevyRoutineFolder,
	HevyUserInfo,
	HevyBodyMeasurement,
	HevyExerciseHistoryEntry,
	HevyCreateRoutineBody
} from '#lib/types.js';

export function getUserInfo(throttleMs?: number): Promise<{ data: HevyUserInfo }> {
	return request('/v1/user/info', { throttleMs });
}

export function getWorkoutCount(throttleMs?: number): Promise<{ workout_count: number }> {
	return request('/v1/workouts/count', { throttleMs });
}

export function listWorkouts(
	page = 1,
	pageSize = MAX_PAGE,
	throttleMs?: number
): Promise<{ page: number; page_count: number; workouts: HevyWorkout[] }> {
	return request('/v1/workouts', { query: { page, pageSize }, throttleMs });
}

export function getWorkout(workoutId: string, throttleMs?: number): Promise<HevyWorkout> {
	return request(`/v1/workouts/${workoutId}`, { throttleMs });
}

export function getWorkoutEvents(
	since: string,
	page = 1,
	pageSize = MAX_PAGE,
	throttleMs?: number
): Promise<{ page: number; page_count: number; events: HevyWorkoutEvent[] }> {
	return request('/v1/workouts/events', { query: { since, page, pageSize }, throttleMs });
}

export function listExerciseTemplates(
	page = 1,
	pageSize = MAX_TEMPLATE_PAGE,
	throttleMs?: number
): Promise<{
	page: number;
	page_count: number;
	exercise_templates: HevyExerciseTemplate[];
}> {
	return request('/v1/exercise_templates', { query: { page, pageSize }, throttleMs });
}

export function getExerciseTemplate(id: string, throttleMs?: number): Promise<HevyExerciseTemplate> {
	return request(`/v1/exercise_templates/${id}`, { throttleMs });
}

export function listRoutines(
	page = 1,
	pageSize = MAX_PAGE,
	throttleMs?: number
): Promise<{ page: number; page_count: number; routines: HevyRoutine[] }> {
	return request('/v1/routines', { query: { page, pageSize }, throttleMs });
}

export function getRoutine(id: string, throttleMs?: number): Promise<{ routine: HevyRoutine }> {
	return request(`/v1/routines/${id}`, { throttleMs });
}

export function createRoutine(body: HevyCreateRoutineBody): Promise<{ routine: HevyRoutine }> {
	return request('/v1/routines', { method: 'POST', body });
}

export function listRoutineFolders(
	page = 1,
	pageSize = MAX_PAGE,
	throttleMs?: number
): Promise<{ page: number; page_count: number; routine_folders: HevyRoutineFolder[] }> {
	return request('/v1/routine_folders', { query: { page, pageSize }, throttleMs });
}

export function getExerciseHistory(
	templateId: string,
	startDate?: string,
	endDate?: string,
	throttleMs?: number
): Promise<{ exercise_history: HevyExerciseHistoryEntry[] }> {
	return request(`/v1/exercise_history/${templateId}`, {
		query: { start_date: startDate, end_date: endDate },
		throttleMs
	});
}

export function listBodyMeasurements(
	page = 1,
	pageSize = MAX_PAGE,
	throttleMs?: number
): Promise<{ page: number; page_count: number; body_measurements: HevyBodyMeasurement[] }> {
	return request('/v1/body_measurements', { query: { page, pageSize }, throttleMs });
}
