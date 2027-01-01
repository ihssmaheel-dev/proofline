<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { BarChart3, ExternalLink, Plus, ShieldCheck, Trash2 } from '@lucide/svelte';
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
	import { stageLabel } from '#lib/components/domain/status-meta';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let addEvidenceOpen = $state(false);
	let weeklyViewMode = $state<'chart' | 'table'>('chart');
	let auditFilter = $derived(data.entityFilter);
	let newEvidenceCategory = $state('production');

	const d = $derived(data.dashboard);
	const p = $derived(data.practiceSummary);
	const maxFunnel = $derived(Math.max(1, ...d.funnel.map((f) => f.count)));
	const maxWeekly = $derived(Math.max(1, ...d.weeklyTrend.map((w) => w.count)));
	const maxPractice = $derived(Math.max(1, ...p.weeklyPracticeTrend.map((w) => w.count)));

	const evidenceCategoryOptions: SelectOption[] = [
		{ value: 'production', label: 'Production Proof' },
		{ value: 'personal', label: 'Personal Project' },
		{ value: 'certification', label: 'Certification' },
		{ value: 'story', label: 'Engineering Story' }
	];

	const auditEntityOptions: SelectOption[] = [
		{ value: 'all', label: 'All entities' },
		{ value: 'application', label: 'Applications' },
		{ value: 'job', label: 'Opportunities' },
		{ value: 'task', label: 'Tasks' },
		{ value: 'career_evidence', label: 'Career Evidence' },
		{ value: 'import_run', label: 'Imports' },
		{ value: 'user_preferences', label: 'Preferences' },
		{ value: 'api_credential', label: 'API Tokens' }
	];

	function handleAuditEntityChange(val: string) {
		auditFilter = val;
		const qs = val && val !== 'all' ? `?entityType=${encodeURIComponent(val)}` : '';
		void goto(`/insights${qs}`);
	}

	function parseTechStack(json: string | null): string[] {
		if (!json) return [];
		try {
			const parsed = JSON.parse(json) as unknown;
			return Array.isArray(parsed) ? parsed.map(String) : [];
		} catch {
			return [];
		}
	}
</script>

<svelte:head>
	<title>Insights & Evidence — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<!-- Page Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1
				class="sr-only text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:not-sr-only"
			>
				Insights & Career Evidence
			</h1>
			<p class="text-[12.5px] text-[var(--text-secondary)] md:mt-1">
				Verified funnel cohorts (excluding saved drafts), response velocity, proof inventory, and
				audit logs.
			</p>
		</div>

		<Button variant="primary" size="md" onclick={() => (addEvidenceOpen = true)}>
			<Plus class="size-4" />
			<span>Add career evidence</span>
		</Button>
	</div>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<!-- Cohort Summary Banner + 3-Cell Metric Strip -->
	<div
		class="grid grid-cols-3 overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="px-3 py-3 md:px-4 md:py-3.5">
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Submitted Cohort</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{d.cohortSummary.submittedCount}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				{d.cohortSummary.savedExcludedCount} drafts excluded
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Meaningful Replies</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{d.cohortSummary.responseRatePct}%
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				{d.cohortSummary.meaningfulReplyCount} replies
			</div>
		</div>

		<div class="relative px-3 py-3 md:px-4 md:py-3.5">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Interview Rate</div>
			<div class="mt-0.5 text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]">
				{d.cohortSummary.interviewRatePct}%
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				{d.cohortSummary.missingAppliedDateCount > 0
					? `${d.cohortSummary.missingAppliedDateCount} missing date`
					: 'All dates verified'}
			</div>
		</div>
	</div>

	<!-- Funnel & 8-Week Velocity (Equal-2 Grid) -->
	<div class="grid gap-5 lg:grid-cols-2">
		<!-- Funnel -->
		<section
			class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
		>
			<div
				class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
			>
				<div>
					<h2 class="text-[13.5px] font-semibold">Verified Conversion Funnel</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">
						Cohort denominator: {d.cohortSummary.submittedCount} submitted ({
							d.cohortSummary.savedExcludedCount
						}
						drafts excluded)
					</p>
				</div>
				<BarChart3 class="size-4 text-[var(--text-muted)]" />
			</div>

			<div class="space-y-3.5 p-4">
				{#each d.funnel as step (step.stage)}
					{const pct = $derived(Math.round((step.count / maxFunnel) * 100))}
					<div>
						<div class="mb-1.5 flex items-center justify-between text-[12.5px]">
							<span class="font-medium text-[var(--text-primary)]">{step.stage}</span>
							<span class="font-mono font-semibold text-[var(--text-secondary)] tabular-nums">
								{step.count}
							</span>
						</div>
						<div class="h-1.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
							<div
								class="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
								style:width="{pct}%"
							></div>
						</div>
					</div>
				{/each}
			</div>
		</section>

		<!-- 8-Week Velocity -->
		<section
			class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
		>
			<div
				class="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3"
			>
				<div>
					<h2 class="text-[13.5px] font-semibold">Weekly Submission Velocity</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">True ISO week boundaries (8w)</p>
				</div>
				<div
					role="group"
					aria-label="Weekly trend presentation toggle"
					class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
				>
					<button
						type="button"
						onclick={() => (weeklyViewMode = 'chart')}
						class={[
							'h-7 rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors',
							weeklyViewMode === 'chart'
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
								: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
						]}
					>
						Chart
					</button>
					<button
						type="button"
						onclick={() => (weeklyViewMode = 'table')}
						class={[
							'h-7 rounded-[6px] px-2.5 text-[11.5px] font-medium transition-colors',
							weeklyViewMode === 'table'
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
								: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
						]}
					>
						Counts
					</button>
				</div>
			</div>

			<div class="p-4">
				{#if weeklyViewMode === 'chart'}
					<div class="grid h-44 grid-cols-8 items-end gap-2 pt-3">
						{#each d.weeklyTrend as w (w.weekStart)}
							{const heightPct = $derived(
								w.count === 0 ? 6 : Math.max(14, Math.round((w.count / maxWeekly) * 100))
							)}
							<div class="flex h-full flex-col items-center justify-end gap-1.5">
								<span
									class="font-mono text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums"
								>
									{w.count}
								</span>
								<div
									class={[
										'w-full max-w-[30px] rounded-t-[6px] transition-all',
										w.count > 0 ? 'bg-[var(--accent)]' : 'bg-[var(--bg-subtle)]'
									]}
									style:height="{heightPct}%"
									title="Week of {w.weekStart}: {w.count} submitted"
								></div>
								<span class="font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
									{w.weekStart.slice(5)}
								</span>
							</div>
						{/each}
					</div>
				{:else}
					<table class="w-full border-collapse text-left text-[12.5px]">
						<thead
							class="border-b border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-muted)]"
						>
							<tr>
								<th class="py-1.5 pr-3">Week start (ISO)</th>
								<th class="py-1.5 text-right">Submitted</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-[var(--border-hairline)]">
							{#each d.weeklyTrend as w (w.weekStart)}
								<tr>
									<td class="py-2 pr-3 font-mono text-[var(--text-secondary)]">{w.weekStart}</td>
									<td class="py-2 text-right font-mono font-semibold tabular-nums">{w.count}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</section>
	</div>

	<!-- Weekly Preparation Practice (Isolated from Application Submissions Funnel) -->
	<section
		aria-labelledby="prep-insights-heading"
		class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div
			class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3"
		>
			<div>
				<h2 id="prep-insights-heading" class="text-[13.5px] font-semibold">
					Preparation Practice Metrics (30d)
				</h2>
				<p class="text-[11.5px] text-[var(--text-muted)]">
					Tracks interview, spoken English &amp; coding practice separately from job application
					counts
				</p>
			</div>
			<a href="/preparation" class="text-[12.5px] font-medium text-[var(--accent)] hover:underline">
				Open Preparation ->
			</a>
		</div>

		<div class="grid gap-4 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
			<div class="space-y-3">
				<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
					<div
						class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2"
					>
						<div class="text-[11px] text-[var(--text-muted)]">Attempts (30d)</div>
						<div class="font-mono text-[17px] font-semibold tabular-nums">{p.totalAttempts}</div>
					</div>
					<div
						class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2"
					>
						<div class="text-[11px] text-[var(--text-muted)]">Items Practiced</div>
						<div class="font-mono text-[17px] font-semibold tabular-nums">
							{p.practicedOverallCount} / {p.totalItems}
						</div>
					</div>
					<div
						class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2"
					>
						<div class="text-[11px] text-[var(--text-muted)]">Avg Confidence</div>
						<div class="font-mono text-[17px] font-semibold tabular-nums">
							{p.avgConfidence > 0 ? `${p.avgConfidence}/5` : '—'}
						</div>
					</div>
					<div
						class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2"
					>
						<div class="text-[11px] text-[var(--text-muted)]">Review Due</div>
						<div
							class="font-mono text-[17px] font-semibold tabular-nums {p.dueReviewCount > 0
								? 'text-[var(--status-warning-fg)]'
								: ''}"
						>
							{p.dueReviewCount}
						</div>
					</div>
				</div>

				<div class="grid grid-cols-2 gap-2 text-[12px] sm:grid-cols-4">
					{#each
						[
							{ key: 'behavioral', label: 'HR / Behavioral' },
							{ key: 'technical', label: 'Technical' },
							{ key: 'english', label: 'Spoken English' },
							{ key: 'coding', label: 'Coding' }
						] as cat (cat.key)
					}
						{const stat = $derived(
							p.byCategory[cat.key] ?? { itemsTotal: 0, practiced: 0, attempts: 0, needsReview: 0 }
						)}
						<div
							class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-2"
						>
							<div class="text-[11px] text-[var(--text-muted)]">{cat.label}</div>
							<div class="mt-0.5 font-mono font-semibold tabular-nums">
								{stat.practiced}/{stat.itemsTotal}
							</div>
							<div class="text-[10.5px] text-[var(--text-secondary)]">
								{stat.attempts} tries · {stat.needsReview} review
							</div>
						</div>
					{/each}
				</div>
			</div>

			<div
				class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3"
			>
				<div class="mb-2 flex items-center justify-between text-[12px]">
					<span class="font-semibold text-[var(--text-primary)]">6-Week Practice Volume</span>
					<span class="text-[11px] text-[var(--text-muted)]">Attempts / week</span>
				</div>
				<div class="space-y-1.5">
					{#each p.weeklyPracticeTrend as week (week.weekStart)}
						<div class="flex items-center gap-2.5 text-[11.5px]">
							<span class="w-12 shrink-0 font-mono text-[var(--text-muted)] tabular-nums">
								{week.label}
							</span>
							<div class="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
								<div
									class="h-full rounded-full bg-[var(--accent)]"
									style="width: {Math.round((week.count / maxPractice) * 100)}%;"
								></div>
							</div>
							<span class="w-6 shrink-0 text-right font-mono font-semibold tabular-nums">
								{week.count}
							</span>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</section>

	<!-- Geography Breakdown DataTable + Career Evidence -->
	<div class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
		<!-- Geography DataTable -->
		<DataTable
			title="Country Breakdown"
			subtitle="Verified opportunities vs submitted applications & confirmed sponsors"
			isEmpty={d.countryBreakdown.length === 0}
		>
			{#snippet empty()}
				<EmptyState
					title="No geographic records yet"
					description="Country coverage populates automatically from verified opportunities and submitted applications."
				/>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Country</th>
					<th class="text-right">Roles</th>
					<th class="text-right">Apps</th>
					<th class="text-right">Sponsors</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each d.countryBreakdown as row (row.country)}
					<tr>
						<td class="font-semibold text-[var(--text-primary)]">{row.country}</td>
						<td class="text-right font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
							{row.jobs}
						</td>
						<td
							class="text-right font-mono text-[12px] font-semibold text-[var(--text-primary)] tabular-nums"
						>
							{row.apps}
						</td>
						<td
							class="text-right font-mono text-[12px] text-[var(--status-positive-fg)] tabular-nums"
						>
							{row.explicitSponsor}
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each d.countryBreakdown as row (row.country)}
					<div class="mobile-card flex items-center justify-between gap-3">
						<div>
							<div class="font-semibold text-[var(--text-primary)]">{row.country}</div>
							<div class="text-[11.5px] text-[var(--text-muted)]">
								{row.explicitSponsor} role-level sponsors
							</div>
						</div>
						<div class="flex items-center gap-3 font-mono text-[12px] tabular-nums">
							<span class="text-[var(--text-secondary)]">{row.jobs} roles</span>
							<span class="font-semibold text-[var(--text-primary)]">{row.apps} apps</span>
						</div>
					</div>
				{/each}
			{/snippet}
		</DataTable>

		<!-- Career Evidence Library -->
		<section
			class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
		>
			<div
				class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
			>
				<div>
					<h2 class="text-[13.5px] font-semibold">Career Evidence Library</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">
						Verified production systems & personal portfolio proof used in tailoring
					</p>
				</div>
				<ShieldCheck class="size-4 text-[var(--status-positive-fg)]" />
			</div>

			<div class="space-y-4 p-4">
				{#each
					[
						{
							title: 'Production Engineering Proof',
							items: d.careerEvidence.production,
							tone: 'positive' as const
						},
						{
							title: 'Personal Projects',
							items: d.careerEvidence.personal,
							tone: 'brand' as const
						},
						{ title: 'Other Evidence', items: d.careerEvidence.other, tone: 'neutral' as const }
					] as group (group.title)
				}
					<div>
						<div class="mb-2 flex items-center justify-between">
							<h3
								class="text-[11.5px] font-semibold tracking-wide text-[var(--text-muted)] uppercase"
							>
								{group.title}
							</h3>
							<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
								{group.items.length}
							</span>
						</div>

						{#if group.items.length === 0}
							<p class="text-[12px] text-[var(--text-muted)]">None recorded in this category.</p>
						{:else}
							<div class="space-y-2">
								{#each group.items as item (item.id)}
									{const stack = $derived(parseTechStack(item.techStackJson))}
									<div
										class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3"
									>
										<div class="flex items-start justify-between gap-2">
											<div class="min-w-0">
												<div class="flex flex-wrap items-center gap-2">
													<span class="text-[13px] font-semibold text-[var(--text-primary)]">
														{item.title}
													</span>
													<StatusBadge tone={group.tone}>{item.organizationOrProject}</StatusBadge>
												</div>
												<p class="mt-1 text-[12px] text-[var(--text-secondary)]">
													{item.summary}
												</p>
												{#if item.impactMetrics}
													<div class="mt-1 text-[12px] font-medium text-[var(--text-primary)]">
														Impact: {item.impactMetrics}
													</div>
												{/if}
												{#if stack.length > 0}
													<div class="mt-2 flex flex-wrap gap-1">
														{#each stack as tech (tech)}
															<span
																class="rounded border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
															>
																{tech}
															</span>
														{/each}
													</div>
												{/if}
												{#if item.url}
													<a
														href={item.url}
														target="_blank"
														rel="noopener noreferrer"
														class="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
													>
														<span>Proof link</span>
														<ExternalLink class="size-3" />
													</a>
												{/if}
											</div>

											<form method="POST" action="?/deleteEvidence" {@attach enhance()}>
												<input type="hidden" name="evidenceId" value={item.id} />
												<Button
													type="submit"
													variant="ghost"
													size="sm"
													aria-label="Delete {item.title}"
												>
													<Trash2 class="size-3.5 text-[var(--text-muted)]" />
												</Button>
											</form>
										</div>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	</div>

	<!-- Sync Diagnostics & Immutable Audit Trail DataTables -->
	<div class="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.4fr)]">
		<!-- Sync Runs DataTable -->
		<DataTable
			title="Recent Sync & Review Status"
			subtitle="{d.reviewQueue.length} pending review items"
			isEmpty={d.syncRuns.length === 0}
		>
			{#snippet toolbar()}
				<a
					href="/settings/import"
					class="text-[12px] font-medium text-[var(--accent)] hover:underline"
				>
					Reconcile in Settings ->
				</a>
			{/snippet}

			{#snippet empty()}
				<EmptyState
					title="No automated sync runs logged yet"
					description="Background assistant or workbook import runs will appear here."
				/>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Source</th>
					<th>Started</th>
					<th class="text-right">Read</th>
					<th>Status</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each d.syncRuns.slice(0, 8) as run (run.id)}
					<tr>
						<td class="font-medium text-[var(--text-primary)]">{run.source}</td>
						<td class="font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums">
							{run.startedAt.slice(0, 16).replace('T', ' ')}
						</td>
						<td class="text-right font-mono text-[12px] tabular-nums">{run.recordsRead}</td>
						<td>
							<StatusBadge
								dot
								tone={
									run.status === 'succeeded' || run.status === 'completed'
										? 'positive'
										: run.status === 'failed'
											? 'critical'
											: 'warning'
								}
							>
								{stageLabel(run.status)}
							</StatusBadge>
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each d.syncRuns.slice(0, 8) as run (run.id)}
					<div class="mobile-card flex items-center justify-between gap-2">
						<div class="min-w-0">
							<div class="truncate text-[13px] font-semibold text-[var(--text-primary)]">
								{run.source}
							</div>
							<div class="font-mono text-[11px] text-[var(--text-muted)]">
								{run.startedAt.slice(0, 16).replace('T', ' ')} · {run.recordsRead} read
							</div>
						</div>
						<StatusBadge
							dot
							tone={
								run.status === 'succeeded' || run.status === 'completed'
									? 'positive'
									: run.status === 'failed'
										? 'critical'
										: 'warning'
							}
						>
							{stageLabel(run.status)}
						</StatusBadge>
					</div>
				{/each}
			{/snippet}
		</DataTable>

		<!-- Immutable Audit Trail DataTable -->
		<DataTable
			title="Immutable Audit Trail"
			subtitle="Latest 50 append-only mutations across owner and assistant actors"
			isEmpty={data.auditEntries.length === 0}
		>
			{#snippet toolbar()}
				<div class="w-44">
					<Select
						size="sm"
						ariaLabel="Filter audit trail by entity"
						bind:value={auditFilter}
						onValueChange={handleAuditEntityChange}
						options={auditEntityOptions}
					/>
				</div>
			{/snippet}

			{#snippet empty()}
				<EmptyState
					title="No audit entries match"
					description="Adjust the entity filter or log workspace actions to inspect audit entries."
				/>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Action</th>
					<th>Entity</th>
					<th>Actor</th>
					<th class="text-right">Timestamp</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.auditEntries as entry (entry.id)}
					<tr>
						<td class="font-mono text-[12px] font-medium text-[var(--text-primary)]">
							{entry.action}
						</td>
						<td class="text-[12px] text-[var(--text-secondary)]">
							{entry.entityType}{entry.entityId ? ` (${entry.entityId.slice(0, 8)})` : ''}
						</td>
						<td>
							<StatusBadge>{entry.actorType}</StatusBadge>
						</td>
						<td class="text-right font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums">
							{entry.createdAt.slice(0, 16).replace('T', ' ')}
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.auditEntries as entry (entry.id)}
					<div class="mobile-card flex items-start justify-between gap-2">
						<div class="min-w-0">
							<div class="truncate font-mono text-[12px] font-semibold text-[var(--text-primary)]">
								{entry.action}
							</div>
							<div class="mt-0.5 text-[11.5px] text-[var(--text-secondary)]">
								{entry.entityType}{entry.entityId ? ` (${entry.entityId.slice(0, 8)})` : ''}
							</div>
						</div>
						<div class="flex shrink-0 flex-col items-end gap-1">
							<StatusBadge>{entry.actorType}</StatusBadge>
							<span class="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
								{entry.createdAt.slice(0, 16).replace('T', ' ')}
							</span>
						</div>
					</div>
				{/each}
			{/snippet}
		</DataTable>
	</div>
</div>

<!-- Add Career Evidence Dialog -->
<Dialog
	bind:open={addEvidenceOpen}
	title="Add career evidence"
	description="Verify production impact or personal project proof so tailored resumes stay 100% factual."
>
	<form
		id="add-evidence-form"
		method="POST"
		action="?/addEvidence"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') addEvidenceOpen = false;
			};
		})}
		class="space-y-3"
	>
		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label for="ev-cat" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
					Category
				</label>
				<Select
					id="ev-cat"
					name="category"
					bind:value={newEvidenceCategory}
					options={evidenceCategoryOptions}
				/>
			</div>
			<div>
				<label for="ev-org" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
					Organization or Project *
				</label>
				<Input
					id="ev-org"
					name="organizationOrProject"
					required
					placeholder="e.g., Core Payments Team / Open Source"
				/>
			</div>
		</div>

		<div>
			<label for="ev-title" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Title *
			</label>
			<Input
				id="ev-title"
				name="title"
				required
				placeholder="Zero-downtime PostgreSQL partition migration"
			/>
		</div>

		<div>
			<label
				for="ev-summary"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Summary *
			</label>
			<Textarea
				id="ev-summary"
				name="summary"
				rows={3}
				required
				placeholder="Concise, verifiable description of architecture, ownership, and outcome..."
			/>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="ev-metrics"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Impact metrics
				</label>
				<Input
					id="ev-metrics"
					name="impactMetrics"
					placeholder="p99 latency down 42%, zero incident SLA"
				/>
			</div>
			<div>
				<label
					for="ev-stack"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Tech stack (comma-separated)
				</label>
				<Input id="ev-stack" name="techStack" placeholder="TypeScript, Go, Postgres, Redis" />
			</div>
		</div>

		<div>
			<label for="ev-url" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Proof / repo URL
			</label>
			<Input id="ev-url" name="url" type="url" placeholder="https://github.com/..." />
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (addEvidenceOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="add-evidence-form" variant="primary">Save evidence</Button>
	{/snippet}
</Dialog>
