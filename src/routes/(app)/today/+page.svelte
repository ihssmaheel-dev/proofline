<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		ArrowRight,
		Calendar,
		CheckCircle2,
		ChevronDown,
		Circle,
		ExternalLink,
		Plus,
		Target
	} from '@lucide/svelte';
	import {
		Button,
		Dialog,
		EmptyState,
		Input,
		PageHeader,
		Select,
		StatusBadge,
		type SelectOption
	} from '#lib/components/ui';
	import {
		EChart,
		ProgressOrbit,
		SegmentedMeter,
		buildSparklineOption,
		type ChartThemeTokens
	} from '#lib/components/viz';
	import { RECOMMENDATION_META, VISA_META } from '#lib/components/domain/status-meta';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let overview = $derived(data.overview);
	let budget = $derived(overview.budgetBreakdown);
	let prepSlots = $derived(overview.preparation.slots);
	let allDone = $derived(
		budget.plannedActionsCount > 0 && budget.completedActionsCount >= budget.plannedActionsCount
	);

	let careerTodayTasks = $derived(
		overview.todayTasks.filter(
			(t) => t.linkedEntityType !== 'prep_item' && t.linkedEntityType !== 'prep_assignment'
		)
	);

	let addTaskOpen = $state(false);
	let showSparkTable = $state(false);
	let newPriority = $state('2');

	$effect(() => {
		if (page.url.searchParams.get('add') === '1') {
			addTaskOpen = true;
			void goto('/today', { replace: true, reset: false });
		}
	});

	const priorityOptions: SelectOption[] = [
		{ value: '1', label: 'Urgent (P1)' },
		{ value: '2', label: 'High (P2)' },
		{ value: '3', label: 'Medium (P3)' },
		{ value: '4', label: 'Low (P4)' }
	];

	function localGreeting(tz: string, name: string): string {
		const first = name.trim().split(/\s+/)[0] || 'there';
		let hour: number;
		try {
			const hStr = new Intl.DateTimeFormat('en-GB', {
				timeZone: tz,
				hour: '2-digit',
				hour12: false
			}).format(new Date());
			hour = Number(hStr);
		} catch {
			hour = new Date().getHours();
		}
		if (hour < 12) return `Good morning, ${first}`;
		if (hour < 17) return `Good afternoon, ${first}`;
		return `Good evening, ${first}`;
	}

	function formatDisplayDate(isoDate: string): string {
		try {
			const [y, m, d] = isoDate.split('-').map(Number);
			return new Intl.DateTimeFormat('en-US', {
				timeZone: 'UTC',
				weekday: 'short',
				day: 'numeric',
				month: 'short',
				year: 'numeric'
			}).format(new Date(Date.UTC(y, m - 1, d)));
		} catch {
			return isoDate;
		}
	}

	function daysRemaining(fromIso: string, toIso: string): number {
		const [fy, fm, fd] = fromIso.split('-').map(Number);
		const [ty, tm, td] = toIso.split('-').map(Number);
		const fromMs = Date.UTC(fy, fm - 1, fd);
		const toMs = Date.UTC(ty, tm - 1, td);
		return Math.round((toMs - fromMs) / 86_400_000);
	}

	function taskHref(task: {
		linkedEntityType: string | null;
		linkedEntityId: string | null;
	}): string {
		if (!task.linkedEntityType || !task.linkedEntityId) return '/opportunities';
		switch (task.linkedEntityType) {
			case 'application':
				return `/applications/${task.linkedEntityId}`;
			case 'job':
				return `/opportunities/${task.linkedEntityId}`;
			case 'contact':
				return `/contacts`;
			case 'interview':
				return `/applications`;
			case 'prep_item':
			case 'prep_assignment':
				return `/preparation?item=${encodeURIComponent(task.linkedEntityId)}&from=today`;
			default:
				return '/opportunities';
		}
	}

	function taskTypeLabel(t: { linkedEntityType: string | null; dueDate: string | null }): string {
		if (t.linkedEntityType === 'interview') return 'Interview prep';
		if (t.linkedEntityType === 'application') return 'Follow-up';
		if (t.linkedEntityType === 'job') return 'Opportunity';
		return t.dueDate ? `Due ${t.dueDate.slice(5)}` : 'Action';
	}

	function formatUtcInZone(utcIso: string, tz: string): string {
		try {
			return new Intl.DateTimeFormat('en-GB', {
				timeZone: tz,
				day: '2-digit',
				month: 'short',
				hour: '2-digit',
				minute: '2-digit',
				hour12: false
			}).format(new Date(utcIso));
		} catch {
			return utcIso;
		}
	}

	let budgetSegments = $derived.by(() => {
		const prepRem = Math.max(0, budget.prepPlannedMinutes - budget.prepCompletedMinutes);
		const careerRem = Math.max(0, budget.careerPlannedMinutes - budget.careerCompletedMinutes);
		const free = Math.max(0, overview.dailyActionMinutes - budget.totalPlannedMinutes);
		return [
			{
				label: 'Completed est.',
				value: budget.totalCompletedMinutes,
				tone: 'positive' as const
			},
			{
				label: 'Prep rem.',
				value: prepRem,
				tone: 'cobalt' as const
			},
			{
				label: 'Career rem.',
				value: careerRem,
				tone: 'muted' as const
			},
			{
				label: 'Buffer',
				value: free,
				tone: 'subtle' as const
			}
		];
	});

	let weeklyRatio = $derived(
		overview.metrics.weeklyTarget > 0
			? Math.min(1, overview.metrics.weeklyApplications / overview.metrics.weeklyTarget)
			: 0
	);

	let sparklinePoints = $derived(
		overview.weeklyTrend.map((w, idx) => ({
			label: w.weekStart.slice(5),
			value: w.count,
			detail: `Wk ${w.weekStart}`,
			isCurrent: idx === overview.weeklyTrend.length - 1
		}))
	);

	let subtitleLine = $derived.by(() => {
		const base = `${formatDisplayDate(overview.todayDate)} (${overview.timezone})`;
		if (allDone && budget.plannedActionsCount > 0) {
			return `${base} — All ${budget.plannedActionsCount} queued items completed`;
		}
		const remaining = Math.max(0, budget.plannedActionsCount - budget.completedActionsCount);
		return `${base} — ${remaining} action${remaining === 1 ? '' : 's'} remaining today`;
	});
</script>

<svelte:head>
	<title>Today — Proofline</title>
</svelte:head>

<div class="space-y-6">
	<PageHeader title={localGreeting(overview.timezone, overview.ownerName)} subtitle={subtitleLine}>
		{#snippet meta()}
			{#if overview.offerTargetDate}
				{const rem = $derived(daysRemaining(overview.todayDate, overview.offerTargetDate))}
				<span
					class="inline-flex items-center gap-1.5 font-mono text-[11.5px] text-[var(--text-secondary)] tabular-nums"
				>
					<Target class="size-3.5 text-[var(--accent)]" aria-hidden="true" />
					<span>
						Offer target: {overview.offerTargetDate} ({rem >= 0
							? `${rem}d left`
							: `${Math.abs(rem)}d past`})
					</span>
				</span>
			{/if}
		{/snippet}

		{#snippet actions()}
			<Button variant="secondary" size="md" onclick={() => (addTaskOpen = true)}>
				<Plus class="size-4" />
				<span>Add action</span>
			</Button>
			<a
				href={overview.nextAction ? overview.nextAction.href : '/opportunities'}
				class="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand)] px-3.5 text-[13px] font-medium text-[var(--brand-fg)] transition-colors hover:bg-[var(--brand-hover)]"
			>
				<span>Continue today's plan</span>
				<ArrowRight class="size-3.5" aria-hidden="true" />
			</a>
		{/snippet}
	</PageHeader>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<!-- Asymmetric Main Cockpit Grid (8/12 Work & Prep + 4/12 Momentum & Pipeline) -->
	<div class="grid grid-cols-1 items-start gap-6 *:min-w-0 lg:grid-cols-12">
		<!-- LEFT WORKSPACE (8/12) -->
		<div class="space-y-6 lg:col-span-8">
			<!-- Quiet Daily Focus Panel -->
			<section
				aria-labelledby="focus-panel-heading"
				class="rounded-[var(--radius-surface)] border border-[var(--border-control)] bg-[var(--bg-raised)] p-5 shadow-[var(--shadow-sm)]"
			>
				<div class="flex flex-wrap items-center justify-between gap-4">
					<div class="flex items-center gap-4">
						<ProgressOrbit
							completed={budget.completedActionsCount}
							total={budget.plannedActionsCount}
							size={68}
							ariaLabel="{budget.completedActionsCount} of {budget.plannedActionsCount} planned actions completed"
						/>
						<div>
							<h2
								id="focus-panel-heading"
								class="font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--text-muted)] uppercase"
							>
								Daily focus plan
							</h2>
							<div class="mt-0.5 flex items-baseline gap-1.5">
								<span class="font-display text-[34px] leading-none font-semibold tabular-nums">
									{budget.completedActionsCount}
								</span>
								<span class="text-[15px] text-[var(--text-muted)] tabular-nums">
									/ {budget.plannedActionsCount}
								</span>
								<span class="text-[12.5px] text-[var(--text-secondary)]">actions</span>
							</div>
						</div>
					</div>

					<div class="text-left sm:text-right">
						<div class="text-[12.5px] font-medium text-[var(--text-primary)] tabular-nums">
							{budget.totalCompletedMinutes} min done of {budget.totalPlannedMinutes} min planned
						</div>
						<div class="text-[11.5px] text-[var(--text-muted)] tabular-nums">
							{budget.totalPlannedMinutes > overview.dailyActionMinutes
								? `${budget.totalPlannedMinutes - overview.dailyActionMinutes}m over ${overview.dailyActionMinutes}m daily budget`
								: `Within ${overview.dailyActionMinutes}m daily focus budget`}
						</div>
					</div>
				</div>

				<div class="mt-4">
					<SegmentedMeter mode="composition" segments={budgetSegments} />
				</div>

				<div class="mt-4 border-t border-[var(--border-hairline)] pt-3.5">
					{#if allDone}
						<div class="flex items-center justify-between gap-3">
							<div
								class="flex items-center gap-2 text-[13.5px] font-medium text-[var(--chart-positive)]"
							>
								<CheckCircle2 class="size-4 shrink-0" />
								<span>Today's plan complete</span>
							</div>
							<a
								href="/opportunities"
								class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
							>
								<span>Browse ready roles</span>
								<ArrowRight class="size-3.5" aria-hidden="true" />
							</a>
						</div>
					{:else if overview.nextAction}
						<div class="flex flex-wrap items-center justify-between gap-3">
							<div class="min-w-0 flex-1">
								<div
									class="font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--accent)] uppercase"
								>
									Next action
								</div>
								<div class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{overview.nextAction.title}
								</div>
								<p class="truncate text-[12px] text-[var(--text-secondary)]">
									{overview.nextAction.subtitle} ({overview.nextAction.estimatedMinutes}m est.)
								</p>
							</div>
							<a
								href={overview.nextAction.href}
								class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
							>
								<span>Continue</span>
								<ArrowRight class="size-3.5" />
							</a>
						</div>
					{:else}
						<p class="text-[13px] text-[var(--text-secondary)]">
							No open actions scheduled today. Add a follow-up, application, or study block to
							start.
						</p>
					{/if}
				</div>
			</section>

			<!-- Daily Preparation: Clean 2x2 Hairline Matrix (handles odd custom slot cleanly) -->
			<section aria-labelledby="today-prep-heading" class="space-y-3">
				<div class="flex flex-wrap items-baseline justify-between gap-2">
					<div>
						<h2
							id="today-prep-heading"
							class="font-display text-[19px] font-semibold tracking-tight text-[var(--text-primary)]"
						>
							Daily Preparation
						</h2>
						<p class="text-[12.5px] text-[var(--text-secondary)]">
							Interview &amp; coding modules · {overview.preparation.summary7d.dueReviewCount} due
							for review
						</p>
					</div>
					<a
						href="/preparation"
						class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>Open question bank</span>
						<ArrowRight class="size-3.5" />
					</a>
				</div>

				{#if overview.preparation.assignments.length === 0}
					<div
						class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 text-[13px]"
					>
						<span class="text-[var(--text-secondary)]">
							{overview.preparation.summary7d.totalItems > 0
								? 'No preparation modules scheduled for today.'
								: 'Import your Preparation Bank JSON or add Q&As in Preparation.'}
						</span>
						<a
							href={
								overview.preparation.summary7d.totalItems > 0
									? '/preparation'
									: '/settings?tab=import'
							}
							class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
						>
							<span>
								{overview.preparation.summary7d.totalItems > 0 ? 'Add from bank' : 'Import bank'}
							</span>
							<ArrowRight class="size-3.5" aria-hidden="true" />
						</a>
					</div>
				{:else}
					<div
						class="grid grid-cols-1 gap-px overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--border-hairline)] sm:grid-cols-2"
					>
						{#each prepSlots as slot, idx (slot.slot)}
							{const spanFull = $derived(
								prepSlots.length % 2 === 1 && idx === prepSlots.length - 1
							)}
							<div
								class="flex flex-col justify-between gap-2.5 bg-[var(--bg-raised)] p-4 {spanFull
									? 'sm:col-span-2'
									: ''}"
							>
								{#if slot.assignment}
									{const a = $derived(slot.assignment)}
									{const slotDone = $derived(a.task.status === 'done')}
									<div class="space-y-1.5">
										<div class="flex items-center justify-between gap-2">
											<div class="flex items-center gap-2">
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
														class="inline-flex size-5 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
													>
														{#if slotDone}
															<CheckCircle2 class="size-4 text-[var(--status-positive-fg)]" />
														{:else}
															<Circle class="size-4" />
														{/if}
													</button>
												</form>
												<span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
													{slot.slotLabel}
												</span>
											</div>
											<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
												{a.item.estimatedMinutes}m
											</span>
										</div>

										<p
											class="line-clamp-2 text-[13px] leading-snug {slotDone
												? 'text-[var(--text-muted)] line-through'
												: 'text-[var(--text-secondary)]'}"
										>
											{a.item.prompt}
										</p>
									</div>

									<div class="flex items-center justify-between gap-2 text-[12px]">
										<span
											class={
												slotDone
													? 'font-medium text-[var(--status-positive-fg)]'
													: a.item.needsReview
														? 'font-medium text-[var(--status-warning-fg)]'
														: 'text-[var(--text-muted)]'
											}
										>
											{#if slotDone}
												Done
											{:else if a.item.needsReview}
												Review pending
											{:else}
												Day {a.item.dayNumber}
											{/if}
										</span>
										<a
											href="/preparation?item={encodeURIComponent(a.item.stableId)}&from=today"
											class="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
										>
											<span>{slotDone ? 'Review' : 'Practice'}</span>
											<ArrowRight class="size-3" />
										</a>
									</div>
								{:else}
									<div class="space-y-1">
										<span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
											{slot.slotLabel}
										</span>
										<p class="text-[12.5px] text-[var(--text-muted)]">No item scheduled today.</p>
									</div>
									<a
										href="/preparation?category={encodeURIComponent(slot.slot)}"
										class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
									>
										<span>Browse track</span>
										<ArrowRight class="size-3" />
									</a>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</section>

			<!-- Career Actions Checklist (Minimal, High Signal, No Duplicated Prep) -->
			<section id="career-actions" aria-labelledby="today-actions-heading" class="space-y-3">
				<div class="flex flex-wrap items-baseline justify-between gap-2">
					<div>
						<h2
							id="today-actions-heading"
							class="font-display text-[19px] font-semibold tracking-tight text-[var(--text-primary)]"
						>
							Career Actions
						</h2>
						<p class="text-[12.5px] text-[var(--text-secondary)]">
							{careerTodayTasks.filter((t) => t.status === 'done').length} /
							{careerTodayTasks.length} completed · interviews, follow-ups &amp; ready leads
						</p>
					</div>
					<Button variant="ghost" size="sm" onclick={() => (addTaskOpen = true)}>
						<Plus class="size-3.5" />
						<span>New action</span>
					</Button>
				</div>

				<div
					class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)]"
				>
					{#if careerTodayTasks.length === 0}
						<div class="p-5">
							<EmptyState
								title="No career actions queued"
								description="Queue a follow-up or explore ready opportunities."
							/>
						</div>
					{:else}
						<ul class="divide-y divide-[var(--border-hairline)]">
							{#each careerTodayTasks as task (task.id)}
								{const href = $derived(taskHref(task))}
								{const isDone = $derived(task.status === 'done')}
								<li
									class="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[var(--bg-hover)]"
								>
									<div class="flex min-w-0 flex-1 items-start gap-3">
										<form method="POST" action="?/toggleTask" {@attach enhance()}>
											<input type="hidden" name="taskId" value={task.id} />
											<input type="hidden" name="currentStatus" value={task.status} />
											<input type="hidden" name="version" value={task.version} />
											<button
												type="submit"
												aria-label={
													isDone ? `Mark "${task.title}" open` : `Complete "${task.title}"`
												}
												class="mt-0.5 inline-flex size-5 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:text-[var(--accent)]"
											>
												{#if isDone}
													<CheckCircle2 class="size-4 text-[var(--status-positive-fg)]" />
												{:else}
													<Circle class="size-4" />
												{/if}
											</button>
										</form>

										<div class="min-w-0 flex-1">
											<a
												{href}
												class="block break-words text-[13.5px] font-medium hover:text-[var(--accent)] hover:underline {isDone
													? 'text-[var(--text-muted)] line-through'
													: 'text-[var(--text-primary)]'}"
											>
												{task.title}
											</a>
											<div
												class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[var(--text-muted)]"
											>
												<span
													class={[
														'inline-block size-1.5 shrink-0 rounded-full',
														task.priority <= 1
															? 'bg-[var(--status-critical-fg)]'
															: task.priority === 2
																? 'bg-[var(--accent)]'
																: 'bg-[var(--text-muted)]'
													]}
													aria-hidden="true"
												></span>
												<span>{taskTypeLabel(task)}</span>
												{#if task.reason}
													<span>·</span>
													<span class="min-w-0 break-words">{task.reason}</span>
												{/if}
											</div>
										</div>
									</div>

									<div class="flex shrink-0 items-center gap-2">
										<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
											{task.estimatedMinutes}m
										</span>
										{#if !isDone}
											<form method="POST" action="?/snoozeTask" {@attach enhance()}>
												<input type="hidden" name="taskId" value={task.id} />
												<input type="hidden" name="days" value="1" />
												<input type="hidden" name="version" value={task.version} />
												<button
													type="submit"
													class="rounded-[4px] border border-[var(--border-control)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
												>
													+1d
												</button>
											</form>
										{/if}
									</div>
								</li>
							{/each}
						</ul>
					{/if}

					{#if overview.olderBacklogTasks.length > 0}
						<details class="border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50">
							<summary
								class="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
							>
								<span>Older overdue reminders ({overview.olderBacklogTasks.length})</span>
								<ChevronDown class="size-3.5" />
							</summary>
							<ul
								class="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] bg-[var(--bg-raised)]"
							>
								{#each overview.olderBacklogTasks as oldTask (oldTask.id)}
									<li class="flex items-center justify-between gap-3 px-4 py-2.5 text-[12.5px]">
										<a
											href={taskHref(oldTask)}
											class="truncate font-medium text-[var(--text-primary)] hover:underline"
										>
											{oldTask.title}
										</a>
										<span
											class="shrink-0 font-mono text-[11px] text-[var(--text-muted)] tabular-nums"
										>
											Due {oldTask.dueDate ?? '—'}
										</span>
									</li>
								{/each}
							</ul>
						</details>
					{/if}
				</div>
			</section>
		</div>

		<!-- RIGHT WORKSPACE (4/12) -->
		<aside class="space-y-6 lg:col-span-4">
			<!-- Weekly Pace (Real ECharts Area Sparkline) -->
			<section
				aria-labelledby="weekly-momentum-heading"
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5"
			>
				<div class="flex items-baseline justify-between gap-2">
					<div>
						<h2
							id="weekly-momentum-heading"
							class="font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--text-muted)] uppercase"
						>
							Weekly momentum
						</h2>
						<div class="mt-1 flex items-baseline gap-1.5">
							<span class="text-[26px] leading-none font-semibold tabular-nums">
								{overview.metrics.weeklyApplications}
							</span>
							<span class="text-[14px] text-[var(--text-muted)] tabular-nums">
								/ {overview.metrics.weeklyTarget}
							</span>
							<span class="text-[12px] text-[var(--text-secondary)]">this week</span>
						</div>
					</div>
					<button
						type="button"
						onclick={() => (showSparkTable = !showSparkTable)}
						class="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
					>
						{showSparkTable ? 'Chart' : 'Table'}
					</button>
				</div>

				<div class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--chart-track)]">
					<div
						class="h-full rounded-full bg-[var(--chart-cobalt-4)] transition-[width] duration-200"
						style:width="{Math.round(weeklyRatio * 100)}%"
					></div>
				</div>

				<div class="mt-3">
					{#if showSparkTable}
						<table class="w-full border-collapse text-left text-[12px]">
							<thead class="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
								<tr>
									<th class="py-1.5 font-medium">Week</th>
									<th class="py-1.5 text-right font-medium">Submitted</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-[var(--border-hairline)]">
								{#each overview.weeklyTrend as w (w.weekStart)}
									<tr>
										<td class="py-1 font-mono text-[var(--text-secondary)] tabular-nums">
											{w.weekStart}
										</td>
										<td class="py-1 text-right font-mono font-semibold tabular-nums">{w.count}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					{:else}
						<EChart
							height={118}
							ariaLabel="Six-week submission trend chart"
							buildOption={(t: ChartThemeTokens) => buildSparklineOption(sparklinePoints, t)}
						/>
					{/if}
				</div>

				<div
					class="mt-3 grid grid-cols-2 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-3"
				>
					<div class="pr-3">
						<div class="text-[11px] font-medium text-[var(--text-muted)]">Upcoming interviews</div>
						<div class="mt-0.5 font-mono text-[19px] font-semibold tabular-nums">
							{overview.metrics.upcomingInterviews}
						</div>
					</div>
					<div class="pl-3">
						<div class="text-[11px] font-medium text-[var(--text-muted)]">Follow-ups due</div>
						<div class="mt-0.5 font-mono text-[19px] font-semibold tabular-nums">
							{overview.metrics.followUpsDue}
						</div>
						{#if overview.metrics.urgentFollowUpsDue > 0}
							<div class="text-[11px] font-medium text-[var(--status-warning-fg)]">
								{overview.metrics.urgentFollowUpsDue} overdue
							</div>
						{/if}
					</div>
				</div>

				{#if overview.nextInterview}
					{const iv = $derived(overview.nextInterview)}
					<div class="mt-3 border-t border-[var(--border-hairline)] pt-3">
						<div class="flex items-center justify-between text-[11.5px] text-[var(--accent)]">
							<span class="font-medium">Next interview</span>
							<Calendar class="size-3.5" aria-hidden="true" />
						</div>
						<a
							href="/applications/{iv.interview.applicationId}"
							class="mt-1 block truncate text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
						>
							{iv.companyName} · {iv.interview.roundLabel}
						</a>
						<div class="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
							{formatUtcInZone(iv.interview.scheduledAtUtc, overview.timezone)}
						</div>
					</div>
				{/if}
			</section>

			<!-- Strongest Opportunities (Ready vs Verify-first strictly separated) -->
			<section
				aria-labelledby="strongest-opps-heading"
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5"
			>
				<div class="flex items-baseline justify-between gap-2">
					<h2
						id="strongest-opps-heading"
						class="font-display text-[18px] font-semibold text-[var(--text-primary)]"
					>
						Strongest Opportunities
					</h2>
					<a
						href="/opportunities"
						class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>View all</span>
						<ArrowRight class="size-3.5" aria-hidden="true" />
					</a>
				</div>

				{#if overview.readyOpportunities.length === 0}
					<p class="mt-3 text-[12.5px] text-[var(--text-secondary)]">
						No Ready opportunities queued yet. Verify sponsorship on unconfirmed leads below first.
					</p>
				{:else}
					<ul class="mt-3 divide-y divide-[var(--border-hairline)]">
						{#each overview.readyOpportunities.slice(0, 3) as role (role.id)}
							{const visaMeta = $derived(
								VISA_META[role.visaCategory] ?? {
									label: role.visaCategory,
									tone: 'neutral' as const
								}
							)}
							{const recMeta = $derived(
								RECOMMENDATION_META[role.recommendation] ?? {
									label: role.recommendation,
									tone: 'neutral' as const
								}
							)}
							{const safeHref = $derived(safeExternalHref(role.officialUrl))}
							<li class="space-y-1.5 py-2.5 first:pt-1 last:pb-0">
								<div class="flex items-start justify-between gap-2">
									<div class="min-w-0">
										<a
											href="/opportunities/{role.id}"
											class="block truncate text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
										>
											{role.title}
										</a>
										<div class="text-[11.5px] text-[var(--text-secondary)]">
											{role.companyName} · {role.city ? `${role.city}, ` : ''}{role.country}
										</div>
									</div>
									<span class="shrink-0 font-mono text-[12.5px] font-semibold tabular-nums">
										{role.priorityScore}
									</span>
								</div>

								<div class="flex items-center justify-between gap-2">
									<div class="flex flex-wrap items-center gap-1.5">
										<StatusBadge dot tone={visaMeta.tone}>{visaMeta.label}</StatusBadge>
										<span class="text-[11px] text-[var(--text-muted)]">{recMeta.label}</span>
									</div>
									{#if safeHref}
										<a
											href={safeHref}
											target="_blank"
											rel="noopener noreferrer"
											aria-label="Portal for {role.title}"
											class="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
										>
											<span>Portal</span>
											<ExternalLink class="size-3" />
										</a>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				{/if}

				{#if overview.verifyFirstCount > 0}
					<div class="mt-3 border-t border-[var(--border-hairline)] pt-3">
						<div class="flex items-center justify-between text-[12px]">
							<span class="font-medium text-[var(--text-secondary)]">
								Verify sponsorship first ({overview.verifyFirstCount})
							</span>
							<a
								href="/opportunities?stage=verify_first"
								class="font-medium text-[var(--accent)] hover:underline"
							>
								Review leads
							</a>
						</div>
					</div>
				{/if}
			</section>
		</aside>
	</div>

	<!-- Quiet Milestones & Collapsible Sync Logs -->
	<section
		aria-labelledby="wins-activity-heading"
		class="space-y-3 border-t border-[var(--border-hairline)] pt-5"
	>
		<div class="flex flex-wrap items-baseline justify-between gap-2">
			<h2
				id="wins-activity-heading"
				class="font-display text-[18px] font-semibold text-[var(--text-primary)]"
			>
				Recent Wins &amp; Activity
			</h2>
			<a
				href="/insights"
				class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
			>
				<span>Analytics in Insights</span>
				<ArrowRight class="size-3.5" aria-hidden="true" />
			</a>
		</div>

		{#if overview.milestones.length === 0}
			<p class="text-[12.5px] text-[var(--text-muted)]">
				Complete a practice session, submit an application, or log an interview to record a
				milestone.
			</p>
		{:else}
			<ul class="grid grid-cols-1 gap-x-8 gap-y-2.5 md:grid-cols-2 lg:grid-cols-3">
				{#each overview.milestones as milestone (milestone.id)}
					<li class="flex items-start gap-2.5">
						<span
							aria-hidden="true"
							class="mt-1.5 size-1.5 shrink-0 rounded-full bg-[var(--chart-cobalt-4)]"
						></span>
						<div class="min-w-0">
							<a
								href={milestone.href}
								class="block truncate text-[13px] font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
							>
								{milestone.title}
							</a>
							<div class="text-[11.5px] text-[var(--text-muted)] tabular-nums">
								{milestone.date} — {milestone.detail}
							</div>
						</div>
					</li>
				{/each}
			</ul>
		{/if}

		<details
			class="group rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)]"
		>
			<summary
				class="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
			>
				<span>System logs &amp; sync status ({overview.recentActivity.length} recent)</span>
				<ChevronDown class="size-3.5 transition-transform duration-150 group-open:rotate-180" />
			</summary>
			<div class="border-t border-[var(--border-hairline)] p-4">
				{#if overview.recentActivity.length === 0}
					<p class="text-[12px] text-[var(--text-muted)]">No workspace events recorded yet.</p>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each overview.recentActivity as act (act.id)}
							<li class="flex items-center justify-between gap-3 py-2 text-[12px]">
								<div class="min-w-0">
									<span class="font-mono font-medium text-[var(--text-primary)]">{act.action}</span>
									<span class="ml-2 text-[var(--text-muted)]">
										{act.entityType}{act.entityId ? ` · ${act.entityId.slice(0, 8)}` : ''}
									</span>
								</div>
								<span class="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
									{act.actorType} · {act.createdAt.slice(0, 16).replace('T', ' ')}
								</span>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</details>
	</section>
</div>

<!-- Add Action Dialog -->
<Dialog
	bind:open={addTaskOpen}
	title="Add action for today"
	description="Schedule an application, follow-up, or prep block inside today's focus plan."
>
	<form
		id="add-today-task-form"
		method="POST"
		action="?/addTask"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') addTaskOpen = false;
			};
		})}
		class="space-y-3"
	>
		<div>
			<label
				for="task-title"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Action title *
			</label>
			<Input
				id="task-title"
				name="title"
				required
				placeholder="Submit Singapore role or send Day-5 follow-up"
			/>
		</div>

		<div>
			<label
				for="task-reason"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Reason / outcome *
			</label>
			<Input id="task-reason" name="reason" required placeholder="Why this matters today..." />
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="task-priority"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Priority
				</label>
				<Select
					id="task-priority"
					name="priority"
					bind:value={newPriority}
					options={priorityOptions}
				/>
			</div>
			<div>
				<label
					for="task-minutes"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Minutes (est.)
				</label>
				<Input
					id="task-minutes"
					name="estimatedMinutes"
					type="number"
					min={5}
					max={180}
					defaultValue={15}
					mono
				/>
			</div>
			<div>
				<label
					for="task-due"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Due date
				</label>
				<Input id="task-due" name="dueDate" type="date" defaultValue={overview.todayDate} mono />
			</div>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (addTaskOpen = false)}>Cancel</Button>
		<Button type="submit" form="add-today-task-form" variant="primary">Add to plan</Button>
	{/snippet}
</Dialog>
