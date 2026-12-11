<!-- [AI ASSISTED CODE] Friendly error page — the message is what matters, not a stack trace. -->
<script lang="ts">
	import { page } from '$app/state';

	let { data } = $props();
	// [AI - BEGIN]
	// A component that throws during render/hydration reaches this page with no `data`,
	// so read the error from `page` as well instead of assuming the prop exists.
	type Errorish = { message?: string; status?: number; data?: { code?: string } } | null;
	// svelte-ignore state_referenced_locally
	const err: Errorish = (data?.error ?? page.error) ?? null;
	const status = err?.status ?? page.status;
	// [AI - END]

	const hints: Record<number, string> = {
		404: 'Nothing lives at this address. Run a full sync if you are looking for a workout or exercise that has not been mirrored yet.',
		400: 'The request was malformed.',
		401: 'Hevy refused the API key. Check it in Settings.',
		500: 'Something broke server-side. Check the terminal running the app.'
	};
</script>

<div class="mx-auto max-w-lg py-10">
	<div class="rounded-lg border border-line bg-ink-2 p-5">
		<div class="text-[11px] font-semibold uppercase tracking-[0.09em] text-bad">Error {status}</div>
		<h1 class="mt-2 text-[18px] font-semibold tracking-tight">{err?.message ?? 'Something went wrong'}</h1>
		{#if hints[status]}
			<p class="mt-2 text-[13px] leading-relaxed text-fg-dim">{hints[status]}</p>
		{/if}
		{#if err?.data?.code}
			<p class="mt-2 font-mono text-[11px] text-fg-faint">code: {err.data.code}</p>
		{/if}
		<div class="mt-4 flex gap-2">
			<a
				href="/"
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim"
			>
				Back to dashboard
			</a>
			<a
				href="/settings"
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg"
			>
				Settings
			</a>
		</div>
	</div>
</div>
