<!-- [AI ASSISTED CODE] Review an AI proposal before it touches Hevy. -->
<script module lang="ts">
	export interface DraftSet {
		type?: string;
		weight_kg?: number | null;
		reps?: number | null;
		rep_range?: { start: number; end: number } | null;
		rest_seconds?: number | null;
		notes?: string | null;
		duration_seconds?: number | null;
		distance_meters?: number | null;
	}
	export interface DraftExercise {
		exercise_template_id: string;
		title?: string;
		notes?: string | null;
		rest_seconds?: number | null;
		sets?: DraftSet[];
	}
	export interface Draft {
		id: string;
		title: string;
		status: 'pending' | 'pushed' | 'discarded';
		rationale: string | null;
		hevy_routine_id: string | null;
		hidden?: boolean;
		created_at: string;
		payload: { title: string; exercises: DraftExercise[] };
	}
</script>

<script lang="ts">
	let {
		draft,
		compact = false,
		onchange = null,
		// [AI - BEGIN] Housekeeping callbacks for the already-decided ("earlier") drafts.
		onhide = null,
		onremove = null
		// [AI - END]
	}: {
		draft: Draft;
		compact?: boolean;
		onchange?: ((draft: Draft) => void) | null;
		// [AI - BEGIN]
		onhide?: ((draft: Draft) => void) | null;
		onremove?: ((draft: Draft) => void) | null;
		// [AI - END]
	} = $props();

	let busy = $state(false);
	let error = $state<string | null>(null);
	// Props are read-only in runes mode, so push/discard results live in local override state.
	let override = $state<
		{ status?: Draft['status']; hevyId?: string | null; hidden?: boolean } | null
	>(null);
	let status = $derived(override?.status ?? draft.status);
	let hevyRoutineId = $derived(override?.hevyId ?? draft.hevy_routine_id);
	let hidden = $derived(override?.hidden ?? draft.hidden === true);
	let badgeClass = $derived(
		status === 'pending'
			? 'bg-accent/15 text-accent'
			: status === 'pushed'
				? 'bg-ok/15 text-ok'
				: 'bg-line text-fg-faint'
	);

	function setLabel(s: DraftSet): string {
		if (s.rep_range) return `${s.rep_range.start}–${s.rep_range.end} reps`;
		if (s.reps != null) return `${s.reps} reps`;
		if (s.duration_seconds != null) return `${s.duration_seconds}s`;
		if (s.distance_meters != null) return `${s.distance_meters} m`;
		return '—';
	}

	function weightLabel(s: DraftSet): string {
		return s.weight_kg != null ? `${s.weight_kg} kg` : '';
	}

	async function push() {
		busy = true;
		error = null;
		try {
			const res = await fetch(`/api/drafts/${draft.id}/push`, { method: 'POST' });
			const body = await res.json().catch(() => ({}));
			if (!res.ok) {
				error = body.error ?? `Push failed (${res.status})`;
				return;
			}
			const updated: Draft = {
				...draft,
				status: 'pushed',
				hevy_routine_id: body.routineId ?? null
			};
			override = { status: 'pushed', hevyId: body.routineId ?? null };
			onchange?.(updated);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	async function discard() {
		busy = true;
		error = null;
		try {
			const res = await fetch(`/api/drafts/${draft.id}/discard`, { method: 'POST' });
			if (res.ok) {
				override = { status: 'discarded', hevyId: draft.hevy_routine_id };
				onchange?.({ ...draft, status: 'discarded' });
			} else error = (await res.json().catch(() => ({})))?.error ?? 'Could not discard.';
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	// [AI - BEGIN]
	/** Hiding keeps the draft in the database but takes it out of the Routines lists. */
	async function toggleHidden() {
		busy = true;
		error = null;
		try {
			const res = await fetch(`/api/drafts/${draft.id}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ hidden: !hidden })
			});
			if (!res.ok) {
				error = (await res.json().catch(() => ({})))?.error ?? 'Could not change visibility.';
				return;
			}
			override = { ...(override ?? {}), hidden: !hidden };
			onhide?.({ ...draft, hidden: !hidden });
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}

	let confirmRemove = $state(false);
	// [AI - END]
	// [AI - BEGIN]
	// Soft delete: the confirmed click only starts a countdown — the hard DELETE fires
	// after REMOVE_DELAY_MS unless Undo is pressed, so a removal is never instant.
	const REMOVE_DELAY_MS = 5000;
	let removing = $state(false);
	let removeTimer: ReturnType<typeof setTimeout> | null = null;

	async function hardRemove() {
		busy = true;
		error = null;
		try {
			const res = await fetch(`/api/drafts/${draft.id}`, { method: 'DELETE' });
			if (!res.ok) {
				error = (await res.json().catch(() => ({})))?.error ?? 'Could not remove.';
				removing = false;
				return;
			}
			onremove?.(draft);
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
			removing = false;
		} finally {
			busy = false;
		}
	}

	/** Deletes the local draft row. Needs a second click, then a 5 s undo window. */
	function remove() {
		if (removing) return;
		if (!confirmRemove) {
			confirmRemove = true;
			return;
		}
		confirmRemove = false;
		removing = true;
		removeTimer = setTimeout(() => void hardRemove(), REMOVE_DELAY_MS);
	}

	function undoRemove() {
		if (removeTimer) clearTimeout(removeTimer);
		removeTimer = null;
		removing = false;
	}

	$effect(() => () => {
		if (removeTimer) clearTimeout(removeTimer);
	});
	// [AI - END]
</script>

<article class="rounded-lg border border-line bg-ink-2 p-3">
	<div class="flex flex-wrap items-start justify-between gap-2">
		<div>
			<h3 class="text-[14px] font-semibold text-fg">{draft.title}</h3>
			<p class="mt-0.5 text-[11px] text-fg-faint">
				{new Date(draft.created_at).toLocaleDateString()} ·
				{draft.payload.exercises.length} exercises ·
				{draft.payload.exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0)} sets
			</p>
		</div>
		<!-- Alpha-tinted utilities cannot be written as `class:bg-accent/15` (the slash breaks the
		     directive name), so the badge classes are assembled here instead. -->
		<div class="flex items-center gap-1.5">
			<span class="rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide {badgeClass}">
				{status}
			</span>
			<!-- [AI - BEGIN] -->
			{#if hidden}
				<span class="rounded bg-line px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
					hidden
				</span>
			{/if}
			<!-- [AI - END] -->
		</div>
	</div>

	{#if draft.rationale && !compact}
		<p class="mt-2 text-[12px] leading-relaxed text-fg-dim">{draft.rationale}</p>
	{/if}

	<!-- [AI - BEGIN] keyed each: a program may list the same exercise twice, so the template
	     id alone is not a unique key for the block; append the position. -->
	<div class="mt-2.5 space-y-2">
		{#each draft.payload.exercises as ex, i (`${ex.exercise_template_id}:${i}`)}
			<div class="rounded-md border border-line bg-ink px-2.5 py-2">
				<div class="flex items-baseline justify-between gap-2">
					<span class="text-[13px] font-medium text-fg">{ex.title ?? ex.exercise_template_id}</span>
					{#if ex.rest_seconds}<span class="text-[10px] text-fg-faint">rest {ex.rest_seconds}s</span>{/if}
				</div>
				<div class="mt-1 flex flex-wrap gap-1.5">
					{#each ex.sets ?? [] as s, i (i)}
						<span class="rounded border border-line-2 bg-ink-3 px-1.5 py-0.5 text-[11px] tabular text-fg-dim">
							{#if s.type && s.type !== 'normal'}<span class="text-warn">{s.type}</span> {/if}
							{#if weightLabel(s)}<span class="text-accent">{weightLabel(s)}</span> × {/if}
							{setLabel(s)}
						</span>
					{/each}
				</div>
				{#if ex.notes}<p class="mt-1.5 text-[11px] italic text-fg-faint">{ex.notes}</p>{/if}
			</div>
		{/each}
	</div>
	<!-- [AI - END] -->

	{#if error}<p class="mt-2 text-[11px] text-bad">{error}</p>{/if}

	{#if status === 'pending'}
		<div class="mt-3 flex items-center gap-2">
			<button
				onclick={push}
				disabled={busy}
				class="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-accent-dim disabled:opacity-50"
			>
				{busy ? 'Pushing…' : 'Push to Hevy'}
			</button>
			<button
				onclick={discard}
				disabled={busy}
				class="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg disabled:opacity-50"
			>
				Discard
			</button>
		</div>
	{:else if status === 'pushed'}
		<p class="mt-3 text-[11px] text-ok">
			 Saved in Hevy{hevyRoutineId ? ` · routine ${hevyRoutineId.slice(0, 8)}` : ''}
		</p>
	{/if}

	<!-- [AI - BEGIN]
	     Housekeeping for already-decided drafts: Hide keeps the record but takes it out of the
	     lists, Remove deletes the local row after a short undo window (a routine pushed to
	     Hevy stays in the account either way). -->
	{#if compact}
		<div class="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2">
			<button
				onclick={toggleHidden}
				disabled={busy}
				class="rounded-md border border-line px-2.5 py-1 text-[11px] text-fg-dim transition-colors hover:border-line-2 hover:text-fg disabled:opacity-50"
			>
				{hidden ? 'Unhide' : 'Hide'}
			</button>
			<!-- [AI - BEGIN] Undo appears during the 5 s window before the hard delete fires. -->
			{#if removing}
				<button
					onclick={undoRemove}
					class="rounded-md border border-accent/50 bg-accent/10 px-2.5 py-1 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/20"
				>
					Undo
				</button>
			{:else}
				<button
					onclick={remove}
					disabled={busy}
					class="rounded-md border {confirmRemove ? 'border-bad/60 text-bad' : 'border-line text-fg-dim'} px-2.5 py-1 text-[11px] transition-colors hover:border-line-2 hover:text-fg disabled:opacity-50"
				>
					{confirmRemove ? 'Remove for good?' : 'Remove'}
				</button>
			{/if}
			<!-- [AI - END] -->
			<span class="text-[10px] text-fg-faint">
				<!-- [AI - BEGIN] -->
				{removing
					? 'Removing from this app… Hevy keeps routines you already pushed.'
					: confirmRemove
						? 'Hevy keeps routines you already pushed.'
						: hidden
							? 'Hidden — kept for history'
							: ''}
				<!-- [AI - END] -->
			</span>
		</div>
	{/if}
	<!-- [AI - END] -->
</article>
