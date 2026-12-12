// [AI ASSISTED CODE]
// Effective configuration. Values saved in the Settings UI (SQLite) win over `.env`,
// so the app can be re-configured without restarting.
import { getSetting, setSetting, deleteSetting } from './db.js';
import { readEnv } from './env.js';

export interface LlmConfig {
	baseUrl: string;
	apiKey: string;
	model: string;
}

export function hevyKey(): string {
	const key = getSetting('hevy_api_key') ?? readEnv('HEVY_API_KEY') ?? '';
	if (!key) throw new Error('Hevy API key is not configured. Add it in Settings.');
	return key;
}

export function hasHevyKey(): boolean {
	return Boolean(getSetting('hevy_api_key') ?? readEnv('HEVY_API_KEY'));
}

export function llmConfig(): LlmConfig {
	return {
		baseUrl: (getSetting('llm_base_url') ?? readEnv('LLM_BASE_URL') ?? 'https://api.openai.com/v1')
			.replace(/\/+$/, ''),
		apiKey: getSetting('llm_api_key') ?? readEnv('LLM_API_KEY') ?? '',
		model: getSetting('llm_model') ?? readEnv('LLM_MODEL') ?? 'gpt-4o-mini'
	};
}

export function timezone(): string {
	const tz = getSetting('timezone') ?? readEnv('TZ');
	if (tz) return tz;
	return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

// [AI - BEGIN]
/** QOL #7: the only two palettes the CSS knows about; anything else falls back to dark. */
export type Theme = 'dark' | 'light';

export function normalizeTheme(value: unknown): Theme {
	return typeof value === 'string' && value.trim().toLowerCase() === 'light' ? 'light' : 'dark';
}

/** Server-side preference, so the theme follows the account rather than one browser. */
export function theme(): Theme {
	return normalizeTheme(getSetting('theme'));
}
// [AI - END]

/** What the browser is allowed to see — secrets are masked, never returned in full. */
export interface PublicSettings {
	hevyKeyPresent: boolean;
	hevyKeyMasked: string | null;
	hevyKeySource: 'db' | 'env' | 'none';
	llmBaseUrl: string;
	llmModel: string;
	llmKeyPresent: boolean;
	llmKeySource: 'db' | 'env' | 'none';
	timezone: string;
	/** QOL #7: palette the shell should render. */
	theme: Theme;
	/** Custom coach system prompt, or null when the built-in default is in use. */
	coachPrompt: string | null;
}

function mask(value: string | undefined): string | null {
	if (!value) return null;
	if (value.length <= 8) return '••••';
	return `${value.slice(0, 4)}…${value.slice(-4)} (${value.length} chars)`;
}

export function publicSettings(): PublicSettings {
	const dbKey = getSetting('hevy_api_key');
	const envKey = readEnv('HEVY_API_KEY');
	const dbLlm = getSetting('llm_api_key');
	const envLlm = readEnv('LLM_API_KEY');
	return {
		hevyKeyPresent: Boolean(dbKey ?? envKey),
		hevyKeyMasked: mask(dbKey ?? envKey),
		hevyKeySource: dbKey ? 'db' : envKey ? 'env' : 'none',
		llmBaseUrl: getSetting('llm_base_url') ?? readEnv('LLM_BASE_URL') ?? 'https://api.openai.com/v1',
		llmModel: getSetting('llm_model') ?? readEnv('LLM_MODEL') ?? 'gpt-4o-mini',
		llmKeyPresent: Boolean(dbLlm ?? envLlm),
		llmKeySource: dbLlm ? 'db' : envLlm ? 'env' : 'none',
		timezone: timezone(),
		// [AI - BEGIN] QOL #7: the header toggle reads this to pick its icon.
		theme: theme(),
		// [AI - END]
		coachPrompt: getSetting('coach_prompt') ?? null
	};
}

export interface SettingsPatch {
	hevyApiKey?: string | null;
	llmApiKey?: string | null;
	llmBaseUrl?: string | null;
	llmModel?: string | null;
	// [AI - BEGIN] null means "reset to the .env / system default", like the key fields
	timezone?: string | null;
	/** QOL #7: 'dark' | 'light'; null resets to dark. */
	theme?: string | null;
	// [AI - END]
	coachPrompt?: string | null;
}

export function applySettingsPatch(patch: SettingsPatch): void {
	if (patch.hevyApiKey !== undefined) {
		if (patch.hevyApiKey === null || patch.hevyApiKey === '') deleteSetting('hevy_api_key');
		else setSetting('hevy_api_key', patch.hevyApiKey.trim());
	}
	if (patch.llmApiKey !== undefined) {
		if (patch.llmApiKey === null || patch.llmApiKey === '') deleteSetting('llm_api_key');
		else setSetting('llm_api_key', patch.llmApiKey.trim());
	}
	// [AI - BEGIN] null/"" clears the stored value so the .env default applies again;
	// previously `timezone: null` crashed inside .trim() and surfaced as a 500.
	if (patch.llmBaseUrl !== undefined) {
		if (patch.llmBaseUrl === null || patch.llmBaseUrl === '') deleteSetting('llm_base_url');
		else setSetting('llm_base_url', patch.llmBaseUrl.trim());
	}
	if (patch.llmModel !== undefined) {
		if (patch.llmModel === null || patch.llmModel === '') deleteSetting('llm_model');
		else setSetting('llm_model', patch.llmModel.trim());
	}
	if (patch.timezone !== undefined) {
		if (patch.timezone === null || patch.timezone === '') deleteSetting('timezone');
		else setSetting('timezone', patch.timezone.trim());
	}
	// [AI - END]
	// [AI - BEGIN] QOL #7: null/"" removes the preference, which means the dark default.
	if (patch.theme !== undefined) {
		if (patch.theme === null || patch.theme.trim() === '') deleteSetting('theme');
		else setSetting('theme', normalizeTheme(patch.theme));
	}
	// [AI - END]
	if (patch.coachPrompt !== undefined) {
		if (patch.coachPrompt === null || patch.coachPrompt.trim() === '') deleteSetting('coach_prompt');
		else setSetting('coach_prompt', patch.coachPrompt.trim());
	}
}
