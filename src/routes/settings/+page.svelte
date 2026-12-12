<!-- [AI ASSISTED CODE] Secrets live here. Only masked values ever reach the browser. -->
<script lang="ts">
	let { data } = $props();

	let hevyKey = $state('');
	let llmKey = $state('');
	// Fields seed from the server payload, then diverge as the user types.
	// svelte-ignore state_referenced_locally
	let llmBaseUrl = $state(data.settings.llmBaseUrl);
	// svelte-ignore state_referenced_locally
	let llmModel = $state(data.settings.llmModel);
	// svelte-ignore state_referenced_locally
	let tz = $state(data.settings.timezone);
	// The coach prompt editor starts with the effective prompt: the custom one if saved,
	// otherwise the built-in default.
	// svelte-ignore state_referenced_locally
	let coachPrompt = $state(data.settings.coachPrompt ?? data.defaultCoachPrompt);
	// svelte-ignore state_referenced_locally
	let promptCustom = $state(Boolean(data.settings.coachPrompt));

	let saving = $state(false);
	let message = $state<{ kind: 'ok' | 'bad'; text: string } | null>(null);
	let models = $state<string[]>([]);
	let loadingModels = $state(false);

	const commonZones = [
		'Europe/Prague',
		'Europe/London',
		'Europe/Berlin',
		'UTC',
		'America/New_York',
		'America/Los_Angeles',
		'Asia/Tokyo'
	];

	async function save(patch: Record<string, unknown>): Promise<boolean> {
		saving = true;
		message = null;
		try {
			const res = await fetch('/api/settings', {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(patch)
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				message = { kind: 'bad', text: body.error ?? 'Could not save.' };
				return false;
			}
			message = { kind: 'ok', text: 'Saved.' };
			return true;
		} catch (err) {
			message = { kind: 'bad', text: err instanceof Error ? err.message : String(err) };
			return false;
		} finally {
			saving = false;
		}
	}

	async function saveHevyKey() {
		const key = hevyKey.trim();
		if (!key) return;
		if (await save({ hevyApiKey: key })) hevyKey = '';
	}

	async function clearHevyKey() {
		if (await save({ hevyApiKey: null })) message = { kind: 'ok', text: 'Stored key cleared — falling back to .env.' };
	}

	async function saveModel() {
		const patch: Record<string, unknown> = { llmBaseUrl, llmModel };
		if (llmKey.trim()) patch.llmApiKey = llmKey.trim();
		if (await save(patch)) llmKey = '';
	}

	async function saveLocale() {
		await save({ timezone: tz });
	}

	async function saveCoachPrompt() {
		const text = coachPrompt.trim();
		// Saving the default text (or an empty editor) removes the override.
		if (!text || text === data.defaultCoachPrompt.trim()) {
			if (await save({ coachPrompt: null })) {
				coachPrompt = data.defaultCoachPrompt;
				promptCustom = false;
				message = { kind: 'ok', text: 'Saved — the coach uses the built-in default prompt.' };
			}
			return;
		}
		if (await save({ coachPrompt: text })) promptCustom = true;
	}

	async function resetCoachPrompt() {
		if (await save({ coachPrompt: null })) {
			coachPrompt = data.defaultCoachPrompt;
			promptCustom = false;
		}
	}

	async function verifyHevy() {
		saving = true;
		message = null;
		try {
			const res = await fetch('/api/settings', { method: 'POST' });
			const body = await res.json().catch(() => ({}));
			const user = body.user as { name?: string; username?: string; is_pro?: boolean } | undefined;
			message = res.ok
				? {
						kind: 'ok',
						text:
							'Connected as ' + (user?.name ?? user?.username ?? 'unknown') + ' · ' + (user?.is_pro ? 'Pro' : 'free plan')
					}
				: { kind: 'bad', text: body.error ?? 'Hevy rejected the key.' };
		} catch (err) {
			message = { kind: 'bad', text: err instanceof Error ? err.message : String(err) };
		} finally {
			saving = false;
		}
	}

	async function loadModels() {
		loadingModels = true;
		try {
			const res = await fetch('/api/llm/models');
			const body = await res.json().catch(() => ({}));
			models = body.models ?? [];
			if (!models.length) message = { kind: 'bad', text: body.error ?? 'No models returned.' };
		} catch (err) {
			message = { kind: 'bad', text: err instanceof Error ? err.message : String(err) };
		} finally {
			loadingModels = false;
		}
	}

	// svelte-ignore state_referenced_locally
	const last = data.sync.lastReport;
</script>

<h1 class="mb-4 text-xl font-semibold tracking-tight">Settings</h1>

{#if message}
	<div
		class="mb-4 rounded-md border px-3 py-2 text-[12px] {message.kind === 'ok'
			? 'border-ok/40 bg-ok/10 text-ok'
			: 'border-bad/40 bg-bad/10 text-bad'}"
	>
		{message.text}
	</div>
{/if}

<div class="grid gap-4 lg:grid-cols-2">
	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Hevy connection</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			Generate the key at hevy.com → Settings → Developer. Requires Hevy Pro. It is stored server-side and
			never sent to the browser; requests to Hevy are proxied.
		</p>

		{#if data.username}
			<p class="mt-2 text-[12px] text-fg-dim">
				Mirrored account: <span class="text-fg">{data.athlete ?? data.username}</span>
				{#if data.weightUnit}(units {data.weightUnit}){/if}
			</p>
		{/if}
		<p class="mt-1 text-[11px] text-fg-faint">
			Current key: {data.settings.hevyKeyMasked ?? 'none'} · source {data.settings.hevyKeySource}
		</p>

		<label class="mt-2 block text-[11px] text-fg-faint" for="hevy-key">New Hevy API key</label>
		<input
			id="hevy-key"
			bind:value={hevyKey}
			type="password"
			autocomplete="off"
			spellcheck="false"
			placeholder="paste Hevy API key"
			class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 font-mono text-[12px] outline-none placeholder:text-fg-faint focus:border-line-2"
		/>
		<div class="mt-2 flex flex-wrap gap-2">
			<button
				onclick={saveHevyKey}
				disabled={saving || !hevyKey.trim()}
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-accent-dim disabled:opacity-40"
			>
				Save key
			</button>
			<button
				onclick={verifyHevy}
				disabled={saving}
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim hover:border-line-2 hover:text-fg disabled:opacity-40"
			>
				Test connection
			</button>
			<button
				onclick={clearHevyKey}
				disabled={saving}
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-faint hover:border-bad hover:text-bad disabled:opacity-40"
				title="Clear the stored key and fall back to HEVY_API_KEY from .env"
			>
				Clear stored key
			</button>
		</div>
	</section>

	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Coach model</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			Any OpenAI-compatible endpoint. The base URL is the root that exposes
			<span class="font-mono text-[11px]">/chat/completions</span>.
		</p>

		<label class="mt-3 block text-[11px] text-fg-faint" for="llm-base-url">Base URL</label>
		<input
			id="llm-base-url"
			bind:value={llmBaseUrl}
			spellcheck="false"
			class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 font-mono text-[12px] outline-none focus:border-line-2"
		/>

		<label class="mt-3 block text-[11px] text-fg-faint" for="llm-model">Model</label>
		<input
			id="llm-model"
			bind:value={llmModel}
			list="model-list"
			spellcheck="false"
			class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 font-mono text-[12px] outline-none focus:border-line-2"
		/>
		<datalist id="model-list">
			{#each models as m (m)}
				<option value={m}></option>
			{/each}
		</datalist>

		<label class="mt-3 block text-[11px] text-fg-faint" for="llm-key">
			API key {#if data.settings.llmKeyPresent}
				<span class="text-fg-dim">(set: masked, source {data.settings.llmKeySource})</span>
			{/if}
		</label>
		<input
			id="llm-key"
			bind:value={llmKey}
			type="password"
			autocomplete="off"
			spellcheck="false"
			placeholder="paste model API key"
			class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 font-mono text-[12px] outline-none placeholder:text-fg-faint focus:border-line-2"
		/>

		<div class="mt-2 flex flex-wrap gap-2">
			<button
				onclick={saveModel}
				disabled={saving}
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-accent-dim disabled:opacity-40"
			>
				Save model config
			</button>
			<button
				onclick={loadModels}
				disabled={loadingModels}
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim hover:border-line-2 hover:text-fg disabled:opacity-40"
			>
				{loadingModels ? 'Listing…' : 'List models'}
			</button>
		</div>
	</section>

	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Coach prompt</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			The instructions sent to the coach on every turn, before your training history. The
			TRAINING MEMORY pack is always appended after this text, so the coach stays grounded in
			your logged sessions no matter what you write here.
		</p>
		<p class="mt-1 text-[11px] text-fg-faint">
			Currently using:
			<span class={promptCustom ? 'text-accent' : 'text-fg-dim'}>
				{promptCustom ? 'custom prompt' : 'built-in default'}
			</span>
		</p>

		<textarea
			bind:value={coachPrompt}
			rows="12"
			spellcheck="false"
			class="mt-2 w-full resize-y rounded-md border border-line bg-ink px-3 py-2 font-mono text-[11.5px] leading-relaxed text-fg outline-none focus:border-line-2"
		></textarea>

		<div class="mt-2 flex flex-wrap gap-2">
			<button
				onclick={saveCoachPrompt}
				disabled={saving}
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-accent-dim disabled:opacity-40"
			>
				Save prompt
			</button>
			<button
				onclick={resetCoachPrompt}
				disabled={saving || !promptCustom}
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim hover:border-line-2 hover:text-fg disabled:opacity-40"
				title="Discard the custom prompt and use the built-in default"
			>
				Reset to default
			</button>
		</div>
	</section>

	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Locale</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			Weeks are grouped by Monday using this timezone. Changing it rebuilds the cached session dates.
		</p>
		<label class="mt-2 block text-[11px] text-fg-faint" for="tz-select">Timezone</label>
		<select
			id="tz-select"
			bind:value={tz}
			class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 text-[12px] outline-none focus:border-line-2"
		>
			{#each commonZones as z (z)}
				<option value={z}>{z}</option>
			{/each}
		</select>
		<button
			onclick={saveLocale}
			disabled={saving}
			class="mt-2 rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink hover:bg-accent-dim disabled:opacity-40"
		>
			Save locale
		</button>
	</section>

	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Mirror status</h2>
		<div class="mt-2 space-y-1 text-[12px] text-fg-dim">
			<p>State: <span class="text-fg">{data.sync.stage}</span></p>
			<p>Running: {data.sync.running ? 'yes' : 'no'}</p>
			{#if last}
				<p>
					Last {last.mode} sync: {last.workoutsWritten} workouts, {last.setsWritten} sets,
					{last.templatesWritten} exercises, {last.routinesWritten} routines · {(last.durationMs / 1000).toFixed(1)}s
				</p>
				<p>Finished: {new Date(last.finishedAt).toLocaleString()}</p>
				{#if last.workoutsDeleted}<p>Deleted upstream: {last.workoutsDeleted}</p>{/if}
			{:else}
				<p>No sync has completed yet.</p>
			{/if}
		</div>
		<p class="mt-3 text-[11px] leading-relaxed text-fg-faint">
			The SQLite mirror lives at <span class="font-mono">data/hevy.db</span>. Delete that file to start over;
			Hevy itself is untouched.
		</p>
	</section>

	<!-- [AI - BEGIN]
		QOL quick win #10: a backup that does not depend on Hevy. Both links are plain GETs,
		so the browser's own download UI handles them; the cookie the page already has is
		enough to pass the password gate.
	-->
	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Export the mirror</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			A local backup of everything this app knows: {data.counts.workouts} sessions,
			{data.counts.sets} sets, {data.counts.exercises} exercises, {data.counts.routines} routines,
			{data.counts.drafts} drafts, {data.counts.threads} coach threads and
			{data.counts.measurements} measurements. API keys are never included.
		</p>
		<div class="mt-2 flex flex-wrap gap-2">
			<a
				href="/api/export?format=json"
				download
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim"
			>
				Download JSON
			</a>
			<a
				href="/api/export?format=csv"
				download
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
				title="One row per logged set, warmups marked by set_type"
			>
				Download sets CSV
			</a>
		</div>
		<p class="mt-2 text-[11px] leading-relaxed text-fg-faint">
			JSON is the faithful dump — hidden rows, routine payloads and the whole coach history.
			CSV is the flat set table for a spreadsheet. Re-importing is not supported; the mirror is
			rebuilt from Hevy instead.
		</p>
	</section>
	<!-- [AI - END] -->

	<section class="rounded-lg border border-line bg-ink-2 p-4">
		<h2 class="text-[13px] font-semibold">Access</h2>
		<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
			Everything here — your training history and the stored keys — is guarded by one password, read from
			<span class="font-mono text-[11px]">APP_PASSWORD</span> in <span class="font-mono text-[11px]">.env</span>.
			Leave it empty and the app is open, which is fine on a laptop but not on a server.
		</p>
		<p class="mt-2 text-[12px] text-fg-dim">
			Protection:
			<span class={data.authEnabled ? 'text-ok' : 'text-warn'}>{data.authEnabled ? 'on' : 'off'}</span>
		</p>
		<p class="mt-1 text-[11px] text-fg-faint">
			Changing the password signs every browser out. Scripts can authenticate with
			<span class="font-mono">Authorization: Bearer &lt;password&gt;</span>.
		</p>
		{#if data.authEnabled}
			<a
				href="/logout"
				class="mt-2 inline-block rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
			>
				Sign out this browser
			</a>
		{/if}
	</section>
</div>
