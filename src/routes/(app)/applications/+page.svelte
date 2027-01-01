<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		CalendarClock,
		ChevronLeft,
		ChevronRight,
		Columns3,
		ExternalLink,
		List,
		Plus,
		Search,
		X
	} from '@lucide/svelte';
	import {
		Button,
		DataTable,
		Dialog,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { applicationTone, stageLabel } from '#lib/components/domain/status-meta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let recordModalOpen = $state(false);
	let qInput = $derived(data.filters.q);
	let dragAppId = $state<string | null>(null);
	let dragOverColumn = $state<string | null>(null);

	// Modal controlled selects
	let newStatus = $state('applied');
	let newWorkMode = $state('unknown');

	$effect(() => {
		if (page.url.searchParams.get('add') === '1') {
			recordModalOpen = true;
			void goto('/applications', { replace: true, reset: false });
		}
	});

	const counts = $derived(data.listing.stageCounts);
	const submittedTotal = $derived(Math.max(0, (counts.all ?? 0) - (counts.saved ?? 0)));

	const stageTabs = $derived([
		{ id: 'all', label: 'All', count: counts.all ?? 0 },
		{ id: 'active', label: 'Active', count: counts.active ?? 0 },
		{ id: 'saved', label: 'Saved', count: counts.saved ?? 0 },
		{ id: 'applied', label: 'Applied', count: counts.applied ?? 0 },
		{ id: 'screening', label: 'Screening', count: counts.screening ?? 0 },
		{ id: 'assessment', label: 'Assessment', count: counts.assessment ?? 0 },
		{ id: 'interview', label: 'Interview', count: counts.interview ?? 0 },
		{ id: 'offer', label: 'Offer', count: counts.offer ?? 0 },
		{ id: 'accepted', label: 'Accepted', count: counts.accepted ?? 0 },
		{ id: 'rejected', label: 'Rejected', count: counts.rejected ?? 0 },
		{ id: 'withdrawn', label: 'Withdrawn', count: counts.withdrawn ?? 0 },
		{ id: 'closed', label: 'Closed', count: counts.closed ?? 0 }
	]);

	const boardColumns = [
		{ id: 'applied', label: 'Applied' },
		{ id: 'screening', label: 'Screening' },
		{ id: 'assessment', label: 'Assessment' },
		{ id: 'interview', label: 'Interview' },
		{ id: 'offer', label: 'Offer' }
	] as const;

	const initialStageOptions: SelectOption[] = [
		{ value: 'applied', label: 'Applied (Submitted)' },
		{ value: 'saved', label: 'Saved Draft (Not Submitted)' },
		{ value: 'screening', label: 'Screening' },
		{ value: 'interview', label: 'Interview' },
		{ value: 'offer', label: 'Offer' }
	];

	const workModeOptions: SelectOption[] = [
		{ value: 'unknown', label: 'Unknown' },
		{ value: 'remote', label: 'Remote' },
		{ value: 'hybrid', label: 'Hybrid' },
		{ value: 'onsite', label: 'Onsite' }
	];

	const boardMoveOptions: SelectOption[] = [
		{ value: 'applied', label: 'Applied' },
		{ value: 'screening', label: 'Screening' },
		{ value: 'assessment', label: 'Assessment' },
		{ value: 'interview', label: 'Interview' },
		{ value: 'offer', label: 'Offer' },
		{ value: 'rejected', label: 'Rejected' },
		{ value: 'withdrawn', label: 'Withdrawn' }
	];

	function buildQueryUrl(overrides: Record<string, string | number | null>) {
		const sp = new URLSearchParams();
		const status = overrides.status !== undefined ? overrides.status : data.filters.status;
		const view = overrides.view !== undefined ? overrides.view : data.filters.view;
		const q = overrides.q !== undefined ? overrides.q : qInput;
		const page = overrides.page !== undefined ? overrides.page : 1;

		if (status && status !== 'all') sp.set('status', String(status));
		if (view && view !== 'table') sp.set('view', String(view));
		if (q && String(q).trim()) sp.set('q', String(q).trim());
		if (Number(page) > 1) sp.set('page', String(page));

		const qs = sp.toString();
		return `/applications${qs ? `?${qs}` : ''}`;
	}

	function submitSearch(e: SubmitEvent) {
		e.preventDefault();
		void goto(buildQueryUrl({ page: 1 }));
	}

	function formatLocalInterview(isoUtc: string) {
		try {
			return new Intl.DateTimeFormat('en-GB', {
				timeZone: data.timezone,
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(isoUtc));
		} catch {
			return isoUtc;
		}
	}

	function dropOnColumn(targetStatus: string) {
		dragOverColumn = null;
		if (!dragAppId) return;
		const item = data.listing.items.find((a) => a.id === dragAppId);
		dragAppId = null;
		if (!item || item.status === targetStatus) return;

		const formEl = document.getElementById(`move-form-${item.id}`) as HTMLFormElement | null;
		const input = document.getElementById(`move-status-${item.id}`) as HTMLInputElement | null;
		if (formEl && input) {
			input.value = targetStatus;
			formEl.requestSubmit();
		}
	}

	function setMoveStatusInput(appId: string, nextStatus: string) {
		const input = document.getElementById(`move-status-${appId}`) as HTMLInputElement | null;
		if (input) input.value = nextStatus;
	}
</script>

<svelte:head>
	<title>Applications — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<!-- Page Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1
				class="sr-only text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:not-sr-only"
			>
				Applications
			</h1>
			<p class="text-[12.5px] text-[var(--text-secondary)] md:mt-1">
				Immutable submission history, stage progression, interview dates, and follow-ups.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<!-- Segmented View Switcher -->
			<div
				role="group"
				aria-label="Applications view switcher"
				class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
			>
				<a
					href={buildQueryUrl({ view: 'table', page: 1 })}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors md:h-7',
						data.filters.view === 'table'
							? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
							: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
					]}
				>
					<List class="size-3.5" />
					<span>List</span>
				</a>
				<a
					href={buildQueryUrl({ view: 'board', page: 1 })}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors md:h-7',
						data.filters.view === 'board'
							? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
							: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
					]}
				>
					<Columns3 class="size-3.5" />
					<span>Board</span>
				</a>
				<a
					href={buildQueryUrl({ view: 'calendar', page: 1 })}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors md:h-7',
						data.filters.view === 'calendar'
							? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
							: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
					]}
				>
					<CalendarClock class="size-3.5" />
					<span>Calendar</span>
				</a>
			</div>

			<Button variant="primary" size="md" onclick={() => (recordModalOpen = true)}>
				<Plus class="size-4" />
				<span>Record application</span>
			</Button>
		</div>
	</div>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<!-- 3-Cell Metric Strip -->
	<div
		class="grid grid-cols-3 overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="px-3 py-3 md:px-4 md:py-3.5">
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Active Pipeline</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{counts.active ?? 0}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				{counts.interview ?? 0} in interview stage
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Total Submitted</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{submittedTotal}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				Excludes saved drafts
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Saved Drafts</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{counts.saved ?? 0}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				Pre-submission only
			</div>
		</div>
	</div>

	<!-- Underline Stage Filter Tabs -->
	<div
		aria-label="Filter applications by stage"
		class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)]"
	>
		{#each stageTabs as tab (tab.id)}
			{const isActive = $derived(data.filters.status === tab.id)}
			<a
				href={buildQueryUrl({ status: tab.id, page: 1 })}
				aria-current={isActive ? 'page' : undefined}
				class={[
					'shrink-0 border-b-2 px-2.5 py-2 text-[12.5px] font-medium whitespace-nowrap',
					isActive
						? 'border-[var(--text-primary)] text-[var(--text-primary)]'
						: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
				]}
			>
				{tab.label}
				<span class="ml-1 text-[11px] text-[var(--text-muted)] tabular-nums">({tab.count})</span>
			</a>
		{/each}
	</div>

	<!-- Search Toolbar (shown outside Calendar view) -->
	{#if data.filters.view !== 'calendar'}
		<form onsubmit={submitSearch} class="flex flex-wrap items-center gap-2">
			<Input
				type="search"
				bind:value={qInput}
				aria-label="Search applications"
				placeholder="Search company, role, location..."
				containerClass="flex-1 min-w-[200px] sm:max-w-xs"
			>
				{#snippet leadingIcon()}
					<Search class="size-3.5" />
				{/snippet}
			</Input>
			<Button type="submit" variant="secondary" size="md">Search</Button>
			{#if data.filters.q}
				<a
					href={buildQueryUrl({ q: '', page: 1 })}
					class="inline-flex h-10 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:h-9"
				>
					<X class="size-3.5" />
					<span>Clear</span>
				</a>
			{/if}
		</form>
	{/if}

	<!-- VIEW 1: CALENDAR / INTERVIEW SCHEDULE -->
	{#if data.filters.view === 'calendar' && data.calendar}
		<div class="grid gap-5 lg:grid-cols-2">
			<section
				class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div class="border-b border-[var(--border-hairline)] px-4 py-3">
					<h2 class="text-[13.5px] font-semibold">Interviews & Scheduled Sessions</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">
						Converted to owner timezone: {data.timezone}
					</p>
				</div>
				{#if data.calendar.interviews.length === 0}
					<div class="p-4">
						<EmptyState
							title="No interviews scheduled yet"
							description="Record an interview on any application detail page to see dual-timezone times here."
						/>
					</div>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each data.calendar.interviews as item (item.id)}
							<li class="px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]">
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div>
										<a
											href={`/applications/${item.applicationId}`}
											class="text-[13px] font-semibold text-[var(--text-primary)] hover:underline"
										>
											{item.companyName} — {item.roleTitle}
										</a>
										<div class="text-[12px] text-[var(--text-secondary)]">
											{item.roundLabel} · {item.format}
										</div>
									</div>
									<StatusBadge
										dot
										tone={
											item.status === 'scheduled'
												? 'brand'
												: item.status === 'completed'
													? 'positive'
													: 'neutral'
										}
									>
										{stageLabel(item.status)}
									</StatusBadge>
								</div>
								<div class="mt-2 font-mono text-[11.5px] text-[var(--text-secondary)]">
									{formatLocalInterview(item.scheduledAtUtc)} ({data.timezone})
								</div>
								<div class="text-[11px] text-[var(--text-muted)]">
									Original slot: {item.originalDateTimeText}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section
				class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div class="border-b border-[var(--border-hairline)] px-4 py-3">
					<h2 class="text-[13.5px] font-semibold">Open Follow-up & Application Tasks</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">Ordered chronologically by due date</p>
				</div>
				{#if data.calendar.tasks.length === 0}
					<div class="p-4">
						<EmptyState
							title="No open follow-up dates"
							description="Marking an application submitted automatically schedules a follow-up reminder."
						/>
					</div>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each data.calendar.tasks as t (t.id)}
							<li class="px-4 py-3 transition-colors hover:bg-[var(--bg-hover)]">
								<div class="flex items-center justify-between gap-2">
									<div class="text-[13px] font-medium text-[var(--text-primary)]">{t.title}</div>
									<span class="font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums">
										Due {t.dueDate ?? 'Unscheduled'}
									</span>
								</div>
								<p class="mt-0.5 text-[12px] text-[var(--text-secondary)]">{t.reason}</p>
								{#if t.linkedEntityType === 'application' && t.linkedEntityId}
									<a
										href={`/applications/${t.linkedEntityId}`}
										class="mt-1 inline-block text-[12px] font-medium text-[var(--accent)] hover:underline"
									>
										Open application ->
									</a>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</div>

		<!-- VIEW 2: STAGE PROGRESSION BOARD -->
	{:else if data.filters.view === 'board'}
		<div
			class="no-scrollbar flex gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-5 md:overflow-visible"
		>
			{#each boardColumns as col (col.id)}
				{const colItems = $derived(data.listing.items.filter((a) => a.status === col.id))}
				<div
					role="region"
					aria-label="{col.label} stage column"
					ondragover={(e) => {
						e.preventDefault();
						dragOverColumn = col.id;
					}}
					ondragleave={() => {
						if (dragOverColumn === col.id) dragOverColumn = null;
					}}
					ondrop={() => dropOnColumn(col.id)}
					class={[
						'flex min-h-[240px] w-[260px] shrink-0 flex-col gap-2.5 rounded-[var(--radius-surface)] border p-2.5 transition-colors md:w-auto',
						dragOverColumn === col.id
							? 'border-[var(--accent)] bg-[var(--accent-soft)]'
							: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
					]}
				>
					<div class="flex items-center justify-between px-1 py-0.5">
						<span class="text-[12px] font-semibold text-[var(--text-secondary)]">
							{col.label}
						</span>
						<span
							class="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums"
						>
							{colItems.length}
						</span>
					</div>

					<div class="flex flex-1 flex-col gap-2">
						{#if colItems.length === 0}
							<div
								class="flex flex-1 items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-hairline)] p-4 text-center text-[11.5px] text-[var(--text-muted)]"
							>
								Drop or move here
							</div>
						{:else}
							{#each colItems as app (app.id)}
								<div
									role="article"
									draggable="true"
									ondragstart={() => (dragAppId = app.id)}
									ondragend={() => {
										dragAppId = null;
										dragOverColumn = null;
									}}
									class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3 shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)]"
								>
									<a
										href={`/applications/${app.id}`}
										class="block text-[13px] font-semibold text-[var(--text-primary)] hover:underline"
									>
										{app.companyNameSnapshot}
									</a>
									<div class="mt-0.5 line-clamp-2 text-[12px] text-[var(--text-secondary)]">
										{app.roleTitleSnapshot}
									</div>
									<div
										class="mt-2 flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]"
									>
										<span>{app.countrySnapshot ?? 'INTL'}</span>
										<span>{app.appliedDate ?? 'Draft'}</span>
									</div>

									<!-- Hidden form for drag-and-drop & accessible explicit Move -->
									<form
										id="move-form-{app.id}"
										method="POST"
										action="?/moveStage"
										{@attach enhance()}
										class="mt-2.5 flex items-center gap-1.5"
									>
										<input type="hidden" name="applicationId" value={app.id} />
										<input type="hidden" name="version" value={app.version} />
										<input
											id="move-status-{app.id}"
											type="hidden"
											name="status"
											value={app.status}
										/>
										<Select
											size="sm"
											ariaLabel="Move {app.companyNameSnapshot} {app.roleTitleSnapshot} stage"
											defaultValue={app.status}
											onValueChange={(v: string) => setMoveStatusInput(app.id, v)}
											options={boardMoveOptions}
										/>
										<Button type="submit" variant="secondary" size="sm">Move</Button>
									</form>
								</div>
							{/each}
						{/if}
					</div>
				</div>
			{/each}
		</div>

		<!-- VIEW 3: APPLICATIONS LIST / DATATABLE + MOBILE CARDS -->
	{:else}
		<DataTable isEmpty={data.listing.items.length === 0}>
			{#snippet empty()}
				<EmptyState
					title="No applications match these filters"
					description="Applications only enter Applied status when you confirm submission. Save drafts, record manual applications, or adjust your filter."
				>
					{#snippet action()}
						<Button variant="primary" size="md" onclick={() => (recordModalOpen = true)}>
							Record standalone application
						</Button>
					{/snippet}
				</EmptyState>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Company</th>
					<th>Role &amp; Location</th>
					<th>Stage</th>
					<th>Applied Date</th>
					<th>Next Follow-Up</th>
					<th class="text-right">Actions</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.listing.items as app (app.id)}
					<tr>
						<td>
							<div class="flex items-center gap-2">
								<a
									href={`/applications/${app.id}`}
									class="font-semibold text-[var(--text-primary)] hover:underline"
								>
									{app.companyNameSnapshot}
								</a>
								{#if app.attemptNumber > 1}
									<span
										class="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]"
									>
										#{app.attemptNumber}
									</span>
								{/if}
							</div>
						</td>
						<td>
							<a
								href={`/applications/${app.id}`}
								class="font-medium text-[var(--text-primary)] hover:underline"
							>
								{app.roleTitleSnapshot}
							</a>
							<div class="text-[11.5px] text-[var(--text-muted)]">
								{app.countrySnapshot ?? 'INTL'} · {app.locationSnapshot ?? 'Location unlisted'} ·
								{app.workMode}
							</div>
						</td>
						<td>
							<StatusBadge dot tone={applicationTone(app.status)}>
								{stageLabel(app.status)}
							</StatusBadge>
						</td>
						<td class="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
							{app.appliedDate ?? '—'}
						</td>
						<td class="text-[12px]">
							{#if app.nextTask}
								<span class="text-[var(--text-primary)]">
									{app.nextTask.dueDate ?? 'Scheduled'}
								</span>
							{:else}
								<span class="text-[var(--text-muted)]">None open</span>
							{/if}
						</td>
						<td class="text-right">
							<div class="inline-flex items-center justify-end gap-2">
								<a
									href={`/applications/${app.id}`}
									class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
								>
									<span>Manage</span>
									<ChevronRight class="size-3.5 text-[var(--text-muted)]" />
								</a>
								{#if app.applicationUrl}
									<a
										href={app.applicationUrl}
										target="_blank"
										rel="noopener noreferrer"
										aria-label="Open external application portal for {app.companyNameSnapshot}"
										class="inline-flex size-7 items-center justify-center rounded-[var(--radius-control)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
									>
										<ExternalLink class="size-3.5" />
									</a>
								{/if}
							</div>
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.listing.items as app (app.id)}
					<a
						href={`/applications/${app.id}`}
						class="mobile-card flex items-center justify-between gap-3 transition-transform active:scale-[0.99]"
					>
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<span class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{app.companyNameSnapshot}
								</span>
								<StatusBadge dot tone={applicationTone(app.status)}>
									{stageLabel(app.status)}
								</StatusBadge>
							</div>
							<div class="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
								{app.roleTitleSnapshot}
							</div>
							<div
								class="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]"
							>
								<span class="font-mono tabular-nums">
									{app.appliedDate ?? 'No applied date'}
								</span>
								<span>·</span>
								<span>{app.countrySnapshot ?? 'INTL'} · {app.workMode}</span>
								{#if app.nextTask}
									<span class="text-[var(--status-warning-fg)]">· Due {app.nextTask.dueDate}</span>
								{/if}
							</div>
						</div>
						<ChevronRight class="size-4 shrink-0 text-[var(--text-muted)]" />
					</a>
				{/each}
			{/snippet}

			{#snippet footer()}
				{#if data.listing.pagination.totalPages > 1}
					<div
						class="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[12.5px] text-[var(--text-secondary)]"
					>
						<span class="font-mono tabular-nums">
							Page {data.listing.pagination.page} of {data.listing.pagination.totalPages} ({
								data.listing.pagination.total
							}
							records)
						</span>
						<div class="flex items-center gap-1.5">
							{#if data.listing.pagination.page > 1}
								<a
									href={buildQueryUrl({ page: data.listing.pagination.page - 1 })}
									class="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
								>
									<ChevronLeft class="size-3.5" />
									<span>Previous</span>
								</a>
							{/if}
							{#if data.listing.pagination.page < data.listing.pagination.totalPages}
								<a
									href={buildQueryUrl({ page: data.listing.pagination.page + 1 })}
									class="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
								>
									<span>Next</span>
									<ChevronRight class="size-3.5" />
								</a>
							{/if}
						</div>
					</div>
				{/if}
			{/snippet}
		</DataTable>
	{/if}
</div>

<!-- Record Standalone Application Dialog / Mobile Bottom Sheet -->
<Dialog
	bind:open={recordModalOpen}
	title="Record standalone application"
	description="Add an off-feed or historical submission directly to your tracker."
>
	<form
		id="record-application-form"
		method="POST"
		action="?/createApplication"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') {
					recordModalOpen = false;
				}
			};
		})}
		class="space-y-3"
	>
		{#if newStatus !== 'saved'}
			<div
				class="rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-[12px] text-[var(--status-warning-fg)]"
			>
				Submission integrity: only choose <strong>Applied</strong> or later after you have
				personally submitted this role externally. Use <strong>Saved Draft</strong> for unsubmitted
				roles.
			</div>
		{/if}

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="app-company"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Company *
				</label>
				<Input id="app-company" name="companyName" required placeholder="Acme Tech" />
			</div>
			<div>
				<label
					for="app-role"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Role title *
				</label>
				<Input id="app-role" name="roleTitle" required placeholder="Senior Backend Engineer" />
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="app-status"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Initial stage
				</label>
				<Select
					id="app-status"
					name="status"
					bind:value={newStatus}
					options={initialStageOptions}
				/>
			</div>
			<div>
				<label
					for="app-work-mode"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Work mode
				</label>
				<Select
					id="app-work-mode"
					name="workMode"
					bind:value={newWorkMode}
					options={workModeOptions}
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="app-country"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Country
				</label>
				<Input id="app-country" name="country" placeholder="DE / SG / IN" />
			</div>
			<div>
				<label
					for="app-location"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					City / Location
				</label>
				<Input id="app-location" name="location" placeholder="Berlin" />
			</div>
			<div>
				<label
					for="app-date"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Applied date
				</label>
				<Input id="app-date" name="appliedDate" type="date" defaultValue={data.todayIso} mono />
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="app-resume"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Resume version
				</label>
				<Input id="app-resume" name="resumeVersion" defaultValue={data.defaultResumeVersion} mono />
			</div>
			<div>
				<label
					for="app-url"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Application portal URL
				</label>
				<Input id="app-url" name="applicationUrl" type="url" placeholder="https://..." />
			</div>
		</div>

		<div>
			<label
				for="app-notes"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Notes
			</label>
			<Textarea
				id="app-notes"
				name="notes"
				rows={2}
				placeholder="Referral contact, tailoring notes, submission confirmation ID..."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (recordModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="record-application-form" variant="primary">Save application</Button>
	{/snippet}
</Dialog>
