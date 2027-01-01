<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		ArrowRight,
		Calendar,
		CheckCircle2,
		Circle,
		Clock,
		ExternalLink,
		Plus
	} from '@lucide/svelte';
	import { RECOMMENDATION_META, VISA_META } from '#lib/components/domain/status-meta';
	import {
		Button,
		Dialog,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		type SelectOption
	} from '#lib/components/ui';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let addTaskOpen = $state(false);
	let showTrendTable = $state(false);
	let taskKind = $state('follow_up');
	let overview = $derived(data.overview);

	$effect(() => {
		if (page.url.searchParams.get('add') === '1') {
			addTaskOpen = true;
			void goto('/today', { replace: true, reset: false });
		}
	});

	const taskKindOptions: SelectOption[] = [
		{ value: 'follow_up', label: 'Follow up' },
		{ value: 'apply', label: 'Apply' },
		{ value: 'interview_prep', label: 'Interview prep' },
		{ value: 'practice', label: 'Practice' },
		{ value: 'open_source', label: 'Open source' },
		{ value: 'research', label: 'Research' },
		{ value: 'custom', label: 'Custom' }
	];

	function formatDisplayDate(isoDate: string): string {
		const dt = new Date(`${isoDate}T00:00:00Z`);
		return new Intl.DateTimeFormat('en-GB', {
			weekday: 'short',
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(dt);
	}

	function formatUtcInZone(utcIso: string, tz: string): string {
		return new Intl.DateTimeFormat('en-GB', {
			timeZone: tz,
			day: '2-digit',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit',
			hour12: false
		}).format(new Date(utcIso));
	}

	function taskHref(task: {
		linkedEntityType: string | null;
		linkedEntityId: string | null;
	}): string | null {
		if (!task.linkedEntityId) return null;
		if (task.linkedEntityType === 'job') return `/opportunities/${task.linkedEntityId}`;
		if (task.linkedEntityType === 'application') return `/applications/${task.linkedEntityId}`;
		if (task.linkedEntityType === 'interview') return '/applications?view=calendar';
		if (task.linkedEntityType === 'prep_item')
			return `/preparation?item=${encodeURIComponent(task.linkedEntityId)}&from=today`;
		if (task.linkedEntityType === 'prep_assignment')
			return `/preparation?assignment=${encodeURIComponent(task.linkedEntityId)}&from=today`;
		return null;
	}

	let prepTaskIds = $derived(
		new Set([
			...overview.preparation.assignments.map((a) => a.taskId),
			...overview.todayTasks
				.filter(
					(t) => t.linkedEntityType === 'prep_item' || t.linkedEntityType === 'prep_assignment'
				)
				.map((t) => t.id)
		])
	);
	let careerTodayTasks = $derived(overview.todayTasks.filter((t) => !prepTaskIds.has(t.id)));
	let prepDoneCount = $derived(
		overview.preparation.assignments.filter((a) => a.task.status === 'done').length
	);

	let maxTrendCount = $derived(Math.max(1, ...overview.weeklyTrend.map((w) => w.count)));
	let plannedMinutes = $derived(
		overview.todayTasks
			.filter((t) => t.status !== 'done')
			.reduce((sum, t) => sum + (t.estimatedMinutes ?? 0), 0)
	);
	let budgetPct = $derived(
		Math.min(100, Math.round((plannedMinutes / Math.max(1, overview.dailyActionMinutes)) * 100))
	);
</script>

<svelte:head>
	<title>Today — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<!-- Top Briefing Header & Daily Focus Budget -->
	<section class="flex flex-wrap items-end justify-between gap-4">
		<div>
			<p class="font-mono text-[11.5px] tracking-wide text-[var(--text-muted)] uppercase">
				{formatDisplayDate(overview.todayDate)} · {overview.timezone}
			</p>
			<h1 class="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
				Your next move
			</h1>
			<p class="mt-1 max-w-2xl text-[13px] text-[var(--text-secondary)]">
				{overview.dailyPlan?.objective ??
					'Review verified opportunities or add a target role to start today.'}
			</p>
		</div>

		<div class="flex w-full flex-wrap items-center justify-between gap-4 sm:w-auto sm:justify-end">
			<div class="min-w-[190px] flex-1 sm:flex-initial">
				<div
					class="mb-1.5 flex items-center justify-between text-[11.5px] text-[var(--text-secondary)] tabular-nums"
				>
					<span>Daily Focus Budget</span>
					<span class="font-mono font-medium text-[var(--text-primary)]">
						{plannedMinutes} / {overview.dailyActionMinutes} min
					</span>
				</div>
				<div class="h-1.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
					<div
						class="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
						style="width: {budgetPct}%;"
					></div>
				</div>
			</div>

			<Button variant="primary" size="sm" onclick={() => (addTaskOpen = true)}>
				<Plus class="size-3.5" />
				<span>Add action</span>
			</Button>
		</div>
	</section>

	<!-- 3-Cell Metric Strip with 1px Inset Dividers -->
	<section
		aria-label="Weekly progress overview"
		class="grid grid-cols-3 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="px-3 py-3 md:px-4 md:py-3.5">
			<div class="text-[11px] font-medium text-[var(--text-muted)]">This week's applications</div>
			<div
				class="mt-1 font-mono text-[19px] font-semibold tracking-tight text-[var(--text-primary)] tabular-nums md:text-[21px]"
			>
				{overview.metrics.weeklyApplications} / {overview.metrics.weeklyTarget}
			</div>
			<div class="mt-0.5 hidden text-[11.5px] text-[var(--text-secondary)] md:block">
				Excludes {overview.metrics.savedDrafts} saved draft{overview.metrics.savedDrafts === 1
					? ''
					: 's'}
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<span
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></span>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Follow-ups due</div>
			<div
				class="mt-1 font-mono text-[19px] font-semibold tracking-tight tabular-nums md:text-[21px] {overview
					.metrics.followUpsDue > 0
					? 'text-[var(--status-warning-fg)]'
					: 'text-[var(--text-primary)]'}"
			>
				{overview.metrics.followUpsDue}
			</div>
			<div class="mt-0.5 hidden text-[11.5px] text-[var(--text-secondary)] md:block">
				Active follow-up reminders
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<span
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></span>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Upcoming interviews</div>
			<div
				class="mt-1 font-mono text-[19px] font-semibold tracking-tight text-[var(--text-primary)] tabular-nums md:text-[21px]"
			>
				{overview.metrics.upcomingInterviews}
			</div>
			<div class="mt-0.5 hidden text-[11.5px] text-[var(--text-secondary)] md:block">
				{overview.nextInterview ? `${overview.nextInterview.companyName} next` : 'None scheduled'}
			</div>
		</div>
	</section>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<!-- Main Two-Column Grid -->
	<div class="grid grid-cols-1 gap-5 lg:grid-cols-12">
		<div class="space-y-5 lg:col-span-8">
			<!-- Daily Preparation Group (4 compact slots sharing focus budget) -->
			<section
				aria-labelledby="today-prep-heading"
				class="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div>
						<div class="flex items-center gap-2">
							<h2
								id="today-prep-heading"
								class="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]"
							>
								Preparation
							</h2>
							{#if overview.preparation.summary7d.dueReviewCount > 0}
								<StatusBadge tone="warning">
									{overview.preparation.summary7d.dueReviewCount} review due
								</StatusBadge>
							{/if}
						</div>
						<p class="text-[11.5px] text-[var(--text-muted)]">
							{#if overview.preparation.assignments.length > 0}
								{prepDoneCount} / {overview.preparation.assignments.length} slots completed today
							{:else}
								Daily 2 interview questions, English drill &amp; coding practice
							{/if}
						</p>
					</div>
					<a
						href="/preparation"
						class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>Open Preparation</span>
						<ArrowRight class="size-3.5" />
					</a>
				</div>

				{#if overview.preparation.assignments.length === 0}
					<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[12.5px]">
						<span class="text-[var(--text-secondary)]">
							{overview.preparation.summary7d.totalItems > 0
								? 'No preparation slots scheduled for today yet.'
								: 'Import your Interview & Coding Bank JSON in Settings to populate today’s 4 slots.'}
						</span>
						<a
							href={
								overview.preparation.summary7d.totalItems > 0 ? '/preparation' : '/settings/import'
							}
							class="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-subtle)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
						>
							<span>
								{overview.preparation.summary7d.totalItems > 0 ? 'Browse bank' : 'Import bank'}
							</span>
							<ArrowRight class="size-3.5" />
						</a>
					</div>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each overview.preparation.slots as slot (slot.slot)}
							{#if slot.assignment}
								{const a = $derived(slot.assignment)}
								{const slotDone = $derived(a.task.status === 'done')}
								<li
									class="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
								>
									<div class="flex min-w-0 items-center gap-3">
										<form method="POST" action="?/togglePrepRead" {@attach enhance()}>
											<input type="hidden" name="prepItemId" value={a.item.id} />
											<input type="hidden" name="prepAssignmentId" value={a.id} />
											<input type="hidden" name="read" value={slotDone ? 'false' : 'true'} />
											<button
												type="submit"
												aria-label={
													slotDone
														? `Mark ${slot.slotLabel} unread`
														: `Mark ${slot.slotLabel} as read`
												}
												class="inline-flex size-6 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]"
											>
												{#if slotDone}
													<CheckCircle2 class="size-[18px] text-[var(--status-positive-fg)]" />
												{:else}
													<Circle class="size-[18px]" />
												{/if}
											</button>
										</form>

										<a
											href="/preparation?item={encodeURIComponent(a.item.stableId)}&from=today"
											class="min-w-0 flex-1"
										>
											<div class="flex flex-wrap items-center gap-2">
												<span
													class="text-[12.5px] font-semibold {slotDone
														? 'text-[var(--text-muted)] line-through'
														: 'text-[var(--text-primary)]'}"
												>
													{slot.slotLabel}
												</span>
												<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
													{a.item.estimatedMinutes}m
												</span>
												{#if a.item.needsReview}
													<StatusBadge tone="warning">Review</StatusBadge>
												{/if}
											</div>
											<div class="truncate text-[12.5px] text-[var(--text-secondary)]">
												{a.item.prompt}
											</div>
										</a>
									</div>

									<a
										href="/preparation?item={encodeURIComponent(a.item.stableId)}&from=today"
										class="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
									>
										<span>Answer</span>
										<ArrowRight class="size-3.5" />
									</a>
								</li>
							{/if}
						{/each}
					</ul>
				{/if}
			</section>

			<!-- Today's Actions -->
			<section
				aria-labelledby="today-actions-heading"
				class="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div>
						<h2
							id="today-actions-heading"
							class="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]"
						>
							Today's actions
						</h2>
						<p class="text-[11.5px] text-[var(--text-muted)]">
							{careerTodayTasks.filter((t) => t.status === 'done').length} /
							{careerTodayTasks.length} completed · human-prioritized
							{#if overview.overdueBacklogCount > 0}
								· {overview.overdueBacklogCount} older backlog parked
							{/if}
						</p>
					</div>
					<Button variant="secondary" size="sm" onclick={() => (addTaskOpen = true)}>
						<Plus class="size-3.5" />
						<span>Task</span>
					</Button>
				</div>

				{#if careerTodayTasks.length === 0}
					<div class="p-4">
						<EmptyState
							title="No actions currently due"
							description="No follow-ups, interview preps, or ready leads are queued right now. Verify a new role or add a lead."
						>
							{#snippet action()}
								<a
									href="/opportunities"
									class="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand)] px-3.5 text-[13px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)]"
								>
									<span>Browse opportunities</span>
									<ArrowRight class="size-3.5" />
								</a>
							{/snippet}
						</EmptyState>
					</div>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each careerTodayTasks as task (task.id)}
							{const href = $derived(taskHref(task))}
							{const isDone = $derived(task.status === 'done')}
							<li
								class="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-start sm:justify-between"
							>
								<div class="flex min-w-0 items-start gap-3">
									<form method="POST" action="?/toggleTask" {@attach enhance()}>
										<input type="hidden" name="taskId" value={task.id} />
										<input type="hidden" name="currentStatus" value={task.status} />
										<input type="hidden" name="version" value={task.version} />
										<button
											type="submit"
											aria-label={isDone ? `Mark "${task.title}" open` : `Complete "${task.title}"`}
											class="mt-0.5 inline-flex size-6 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]"
										>
											{#if isDone}
												<CheckCircle2 class="size-[18px] text-[var(--status-positive-fg)]" />
											{:else}
												<Circle class="size-[18px]" />
											{/if}
										</button>
									</form>

									<div class="min-w-0">
										<div class="flex flex-wrap items-center gap-2">
											{#if href}
												<a
													{href}
													class="text-[13.5px] font-medium hover:underline {isDone
														? 'text-[var(--text-muted)] line-through'
														: 'text-[var(--text-primary)]'}"
												>
													{task.title}
												</a>
											{:else}
												<span
													class="text-[13.5px] font-medium {isDone
														? 'text-[var(--text-muted)] line-through'
														: 'text-[var(--text-primary)]'}"
												>
													{task.title}
												</span>
											{/if}
										</div>
										<p class="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
											{task.reason}
										</p>
										<div
											class="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-muted)]"
										>
											<StatusBadge tone="neutral">{task.kind.replace(/_/g, ' ')}</StatusBadge>
											<span class="inline-flex items-center gap-1 font-mono tabular-nums">
												<Clock class="size-3" />
												{task.estimatedMinutes} min
											</span>
											{#if task.dueDate}
												<span class="font-mono tabular-nums">· Due {task.dueDate}</span>
											{/if}
										</div>
									</div>
								</div>

								{#if !isDone}
									<div class="flex shrink-0 items-center gap-1.5 pl-9 sm:pl-0">
										<form method="POST" action="?/snoozeTask" {@attach enhance()}>
											<input type="hidden" name="taskId" value={task.id} />
											<input type="hidden" name="days" value="2" />
											<input type="hidden" name="version" value={task.version} />
											<Button type="submit" variant="ghost" size="sm">Snooze 2d</Button>
										</form>
										{#if href}
											<a
												{href}
												class="inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] md:h-7 md:px-2.5 md:text-[12px]"
											>
												<span>Open</span>
												<ArrowRight class="size-3.5" />
											</a>
										{/if}
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<!-- High-Priority Verified Opportunities -->
			<section
				aria-labelledby="shortlist-heading"
				class="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div>
						<h2
							id="shortlist-heading"
							class="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]"
						>
							High-priority opportunities
						</h2>
						<p class="text-[11.5px] text-[var(--text-muted)]">
							Ranked by transparent 0–100 fit rubric
						</p>
					</div>
					<a
						href="/opportunities"
						class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>All opportunities</span>
						<ArrowRight class="size-3.5" />
					</a>
				</div>

				{#if overview.topOpportunities.length === 0}
					<div class="p-4">
						<EmptyState
							title="No actionable leads yet"
							description="Add an opportunity or import leads to populate your shortlist."
						/>
					</div>
				{:else}
					<div class="divide-y divide-[var(--border-hairline)]">
						{#each overview.topOpportunities as role (role.id)}
							{const recMeta = $derived(
								RECOMMENDATION_META[role.recommendation] ?? {
									label: role.recommendation,
									tone: 'neutral' as const
								}
							)}
							{const visaMeta = $derived(
								VISA_META[role.visaCategory] ?? {
									label: role.visaCategory,
									tone: 'neutral' as const
								}
							)}
							{const safeHref = $derived(safeExternalHref(role.officialUrl))}
							<div
								class="flex flex-col gap-2.5 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)] sm:flex-row sm:items-center sm:justify-between"
							>
								<div class="min-w-0 flex-1">
									<a
										href="/opportunities/{role.id}"
										class="block truncate text-[13.5px] font-medium text-[var(--text-primary)] hover:underline"
									>
										{role.title}
									</a>
									<div
										class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--text-secondary)]"
									>
										<span class="font-medium text-[var(--text-primary)]">{role.companyName}</span>
										<span>·</span>
										<span>{role.city ? `${role.city}, ` : ''}{role.country}</span>
										<span>·</span>
										<span class="tabular-nums">
											{role.freshnessText ?? role.postedAt ?? 'Freshness unconfirmed'}
										</span>
									</div>
								</div>

								<div class="flex shrink-0 flex-wrap items-center gap-2.5">
									<StatusBadge dot tone={visaMeta.tone}>{visaMeta.label}</StatusBadge>
									<span
										class="text-[12px] font-medium {recMeta.tone === 'positive'
											? 'text-[var(--status-positive-fg)]'
											: recMeta.tone === 'warning'
												? 'text-[var(--status-warning-fg)]'
												: 'text-[var(--text-secondary)]'}"
									>
										{recMeta.label}
									</span>
									<span
										class="font-mono text-[13px] font-semibold text-[var(--text-primary)] tabular-nums"
									>
										{role.priorityScore}
									</span>
									{#if safeHref}
										<a
											href={safeHref}
											target="_blank"
											rel="noopener noreferrer"
											aria-label="Open official listing for {role.title} at {role.companyName}"
											class="inline-flex size-8 items-center justify-center rounded-[var(--radius-xs)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
										>
											<ExternalLink class="size-3.5" />
										</a>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</section>
		</div>

		<!-- Secondary Right Column -->
		<aside class="space-y-5 lg:col-span-4">
			<!-- Next Interview Spotlight -->
			<section
				class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
			>
				<div class="flex items-center justify-between">
					<StatusBadge tone="info" dot>Next interview</StatusBadge>
					<Calendar class="size-4 text-[var(--text-muted)]" />
				</div>
				{#if overview.nextInterview}
					{const iv = $derived(overview.nextInterview)}
					<div class="mt-3 space-y-2">
						<div class="text-[15px] font-semibold text-[var(--text-primary)]">
							{iv.companyName}
						</div>
						<div class="text-[12.5px] text-[var(--text-secondary)]">
							{iv.interview.roundLabel} · {iv.roleTitle}
						</div>
						<div
							class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)] tabular-nums"
						>
							<div class="font-medium">
								{formatUtcInZone(iv.interview.scheduledAtUtc, overview.timezone)} ({
									overview.timezone
								})
							</div>
							{#if iv.interview.originalDateTimeText}
								<div class="mt-0.5 text-[var(--text-muted)]">
									Original: {iv.interview.originalDateTimeText}
								</div>
							{/if}
						</div>
						<div class="pt-1">
							<a
								href="/applications/{iv.interview.applicationId}"
								class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
							>
								<span>Prepare &amp; review notes</span>
								<ArrowRight class="size-3.5" />
							</a>
						</div>
					</div>
				{:else}
					<p class="mt-2.5 text-[12.5px] text-[var(--text-secondary)]">
						No interviews currently scheduled. Active applications can record interview dates in
						their timeline.
					</p>
					<a
						href="/applications"
						class="mt-2 inline-block text-[12.5px] font-medium text-[var(--accent)] hover:underline"
					>
						View applications →
					</a>
				{/if}
			</section>

			<!-- Weekly Submissions Mini Chart + Segmented Toggle -->
			<section
				class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
			>
				<div class="flex items-center justify-between gap-2">
					<div>
						<h2 class="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]">
							Weekly submissions
						</h2>
						<p class="text-[11.5px] text-[var(--text-muted)]">Last 6 weeks (submitted)</p>
					</div>
					<div
						class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
					>
						<button
							type="button"
							onclick={() => (showTrendTable = false)}
							class="h-6 rounded-[6px] px-2 text-[11.5px] font-medium transition-colors {!showTrendTable
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
								: 'text-[var(--text-secondary)]'}"
						>
							Chart view
						</button>
						<button
							type="button"
							onclick={() => (showTrendTable = true)}
							class="h-6 rounded-[6px] px-2 text-[11.5px] font-medium transition-colors {showTrendTable
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
								: 'text-[var(--text-secondary)]'}"
						>
							Table view
						</button>
					</div>
				</div>

				{#if showTrendTable}
					<table class="mt-3 w-full text-left text-[12.5px]">
						<thead>
							<tr class="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
								<th class="py-1.5 font-medium">Week starting</th>
								<th class="py-1.5 text-right font-medium">Submitted</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-[var(--border-hairline)]">
							{#each overview.weeklyTrend as row (row.weekStart)}
								<tr>
									<td class="py-1.5 font-mono text-[var(--text-secondary)] tabular-nums">
										{row.weekStart}
									</td>
									<td
										class="py-1.5 text-right font-mono font-medium text-[var(--text-primary)] tabular-nums"
									>
										{row.count}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{:else}
					<div class="mt-3">
						<svg
							viewBox="0 0 260 92"
							role="img"
							aria-label="Weekly submitted applications over the last 6 weeks"
							class="h-[92px] w-full"
						>
							{#each overview.weeklyTrend as bucket, idx (bucket.weekStart)}
								{const barHeight = $derived(Math.round((bucket.count / maxTrendCount) * 52))}
								{const x = $derived(idx * 42 + 8)}
								{const y = $derived(64 - barHeight)}
								<rect
									{x}
									y={Math.max(8, y)}
									width="28"
									height={Math.max(4, barHeight)}
									rx="4"
									fill={
										idx === overview.weeklyTrend.length - 1
											? 'var(--accent)'
											: 'var(--border-control)'
									}
								>
									<title>{bucket.weekStart}: {bucket.count} submitted</title>
								</rect>
								<text
									x={x + 14}
									y="82"
									text-anchor="middle"
									fill="var(--text-muted)"
									font-size="10"
									font-family="var(--font-mono)"
								>
									{bucket.label}
								</text>
							{/each}
						</svg>
					</div>
				{/if}
			</section>

			<!-- Recent Activity -->
			<section
				class="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<h2 class="text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)]">
						Recent activity
					</h2>
					<a
						href="/insights#audit"
						class="text-[12px] font-medium text-[var(--accent)] hover:underline"
					>
						Audit log →
					</a>
				</div>
				{#if overview.recentActivity.length === 0}
					<p class="p-4 text-[12.5px] text-[var(--text-secondary)]">No recorded activity yet.</p>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each overview.recentActivity as entry (entry.id)}
							<li class="flex items-start justify-between gap-2 px-4 py-2.5 text-[12px]">
								<div class="min-w-0">
									<div class="truncate font-medium text-[var(--text-primary)]">
										{entry.action}
									</div>
									<div class="mt-0.5 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
										{formatUtcInZone(entry.createdAt, overview.timezone)}
									</div>
								</div>
								<StatusBadge tone={entry.actorType === 'owner' ? 'info' : 'neutral'}>
									{entry.actorType}
								</StatusBadge>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		</aside>
	</div>
</div>

<Dialog
	bind:open={addTaskOpen}
	title="Add focused action"
	description="Queue an explicit action in your Today list."
>
	<form
		method="POST"
		action="?/addTask"
		{@attach enhance(() => {
			return async ({ update, result }) => {
				await update();
				if (result.type === 'success') addTaskOpen = false;
			};
		})}
		class="space-y-4"
	>
		<div>
			<label
				for="task-title"
				class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Action title
			</label>
			<Input
				id="task-title"
				name="title"
				required
				placeholder="e.g. Follow up with Singapore recruiter"
			/>
		</div>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<div>
				<label
					for="task-kind"
					class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Kind
				</label>
				<Select id="task-kind" name="kind" bind:value={taskKind} options={taskKindOptions} />
			</div>
			<div>
				<label
					for="task-minutes"
					class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Minutes
				</label>
				<Input
					id="task-minutes"
					name="estimatedMinutes"
					type="number"
					min="5"
					max="240"
					mono
					defaultValue="15"
				/>
			</div>
			<div>
				<label
					for="task-due"
					class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Due date
				</label>
				<Input id="task-due" name="dueDate" type="date" mono defaultValue={overview.todayDate} />
			</div>
		</div>
		<div>
			<label
				for="task-reason"
				class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Reason
			</label>
			<Input
				id="task-reason"
				name="reason"
				required
				placeholder="Grounded reason why this moves the search forward"
			/>
		</div>
		<div class="flex justify-end gap-2 pt-2">
			<Button variant="ghost" onclick={() => (addTaskOpen = false)}>Cancel</Button>
			<Button type="submit" variant="primary">Save action</Button>
		</div>
	</form>
</Dialog>
