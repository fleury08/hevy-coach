<!-- [AI ASSISTED CODE] Sign-in screen. Rendered without the app shell (see +layout.svelte). -->
<script lang="ts">
	import { goto } from '$app/navigation';

	let { data } = $props();

	let password = $state('');
	let submitting = $state(false);
	let error = $state<string | null>(null);
	// Seeds from the server payload, then tracks what the endpoint reports.
	// svelte-ignore state_referenced_locally
	let retryAfter = $state(data.retryAfter);
	const minutes = $derived(retryAfter > 0 ? Math.ceil(retryAfter / 60) : 0);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		submitting = true;
		error = null;
		try {
			const res = await fetch('/api/login', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ password, next: data.next })
			});
			const body = await res.json().catch(() => ({}));
			if (res.ok && body.ok) {
				await goto(body.next ?? '/', { refreshAll: true });
				return;
			}
			if (typeof body.retryAfter === 'number') retryAfter = body.retryAfter;
			error = body.error ?? 'Could not sign in.';
			password = '';
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			submitting = false;
		}
	}
</script>

<div class="grid min-h-screen place-items-center px-4 py-10">
	<div class="w-full max-w-sm">
		<div class="mb-5 flex items-center gap-2">
			<span class="grid h-7 w-7 place-items-center rounded-md bg-accent text-ink text-[13px] font-black">H</span>
			<span class="text-[15px] font-semibold tracking-tight">Hevy Coach</span>
		</div>

		<form onsubmit={submit} class="rounded-lg border border-line bg-ink-2 p-5">
			<h1 class="text-[17px] font-semibold tracking-tight">Sign in</h1>
			<p class="mt-1 text-[11.5px] leading-relaxed text-fg-dim">
				This mirror holds your training history and your API keys, so it asks for a password.
			</p>

			<label class="mt-4 block text-[11px] text-fg-faint" for="password">Password</label>
			<input
				id="password"
				name="password"
				type="password"
				bind:value={password}
				autocomplete="current-password"
				required
				spellcheck="false"
				class="mt-1 w-full rounded-md border border-line bg-ink px-3 py-2 text-[13px] outline-none focus:border-line-2"
			/>

			{#if error}
				<p class="mt-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2 text-[12px] text-bad">
					{error}
					{#if minutes > 0}
						<span class="text-fg-dim">({minutes} min left)</span>
					{/if}
				</p>
			{:else if minutes > 0}
				<p class="mt-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[12px] text-warn">
					Locked after too many attempts — try again in {minutes} min.
				</p>
			{/if}

			<button
				type="submit"
				disabled={submitting}
				class="mt-4 w-full rounded-md bg-accent px-3 py-2 text-[13px] font-semibold text-ink transition-colors hover:bg-accent-dim disabled:opacity-40"
			>
				{submitting ? 'Checking…' : 'Sign in'}
			</button>

			<p class="mt-3 text-[11px] leading-relaxed text-fg-faint">
				The browser keeps a signed session for 30 days. Changing <span class="font-mono">APP_PASSWORD</span> in
				<span class="font-mono">.env</span> signs every session out.
			</p>
		</form>
	</div>
</div>
