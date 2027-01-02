<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { ArrowRight, ChevronDown, ExternalLink, Plus, Trash2 } from '@lucide/svelte';
	import {
		Button,
		DataTable,
		Dialog,
		EmptyState,
		Input,
		PageHeader,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import {
		ChartFrame,
		EChart,
		buildCategoryRadarOrBarOption,
		buildConversionFunnelOption,
		buildCountryBarsOption,
		buildMomentumBarLineOption,
		buildPracticeHeatmapOption,
		buildSponsorshipDonutOption,
		buildWeeklyPracticeOption,
		computeFunnelMetrics,
		countryDisplayName,
		formatCountDelta,
		type ChartThemeTokens
	} from '#lib/components/viz';
	import { cn } from '#lib/utils/cn';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let d = $derived(data.dashboard);
	let p = $derived(data.practiceSummary);

	let addEvidenceOpen = $state(false);
	let entityFilter = $derived(data.entityFilter);
	let newEvidenceCategory = $state('production');

	let momentumTable = $state(false);
	let geoTable = $state(false);
	let coverageTable = $state(false);
	let opsOpen = $state(false);

	$effect(() => {
		if (
			typeof window !== 'undefined' &&
			(window.location.hash === '#audit' || data.entityFilter !== 'all')
		) {
			opsOpen = true;
		}
	});

	const rangeOptions = [
		{ value: '30d', label: '30d' },
		{ value: '60d', label: '60d' },
		{ value: '90d', label: '90d' },
		{ value: 'all', label: 'All time' }
	] as const;

	const entityFilterOptions: SelectOption[] = [
		{ value: 'all', label: 'All entities' },
		{ value: 'job', label: 'Jobs' },
		{ value: 'application', label: 'Applications' },
		{ value: 'interview', label: 'Interviews' },
		{ value: 'offer', label: 'Offers' },
		{ value: 'prep_item', label: 'Preparation items' },
		{ value: 'prep_attempt', label: 'Practice logs' },
		{ value: 'review_queue', label: 'Review queue' },
		{ value: 'import_run', label: 'Imports' },
		{ value: 'api_credential', label: 'API tokens' }
	];

	const evidenceCategoryOptions: SelectOption[] = [
		{ value: 'production', label: 'Production System' },
		{ value: 'personal', label: 'Personal Project' },
		{ value: 'certification', label: 'Certification / Credential' },
		{ value: 'story', label: 'Engineering Story' }
	];

	function buildInsightsUrl(overrides: { range?: string; entityType?: string }) {
		const sp = new URLSearchParams();
		const r = overrides.range ?? data.range;
		const e = overrides.entityType ?? data.entityFilter;
		if (r && r !== '30d') sp.set('range', r);
		if (e && e !== 'all') sp.set('entityType', e);
		const qs = sp.toString();
		return qs ? `/insights?${qs}` : '/insights';
	}

	function applyEntityFilter(nextVal: string) {
		void goto(`${buildInsightsUrl({ entityType: nextVal })}#audit`, {
			reset: false
		});
	}

	let funnelMetrics = $derived(computeFunnelMetrics(d.funnel));

	let rangeTitle = $derived(
		data.range === 'all'
			? 'All time'
			: data.range === '60d'
				? 'Last 60d'
				: data.range === '90d'
					? 'Last 90d'
					: 'Last 30d'
	);

	let activeSponsorshipTotal = $derived(d.sponsorshipBreakdown.totalActive);

	let allEvidenceRows = $derived([
		...d.careerEvidence.production.map((item) => ({
			...item,
			groupLabel: 'Production Proof',
			groupTone: 'positive' as const
		})),
		...d.careerEvidence.personal.map((item) => ({
			...item,
			groupLabel: 'Personal Project',
			groupTone: 'brand' as const
		})),
		...d.careerEvidence.other.map((item) => ({
			...item,
			groupLabel: 'Other Verified Proof',
			groupTone: 'neutral' as const
		}))
	]);

	function parseTechStack(raw: string): string[] {
		try {
			const parsed: unknown = JSON.parse(raw);
			return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
		} catch {
			return [];
		}
	}

	function handleCountryChartClick(params: { name: string }) {
		const matched = d.countryBreakdown.find((r) => countryDisplayName(r.country) === params.name);
		if (matched) {
			void goto(`/opportunities?country=${encodeURIComponent(matched.country)}`);
		}
	}
</script>

<svelte:head>
	<title>Insights &amp; Career Evidence — Proofline</title>
</svelte:head>

<div class="space-y-6">
	<PageHeader
		title="Insights & Career Evidence"
		subtitle="Submitted cohort analytics, sponsorship reality, practice proof, and verified impact as of {d.today} ({d.timezone})."
	>
		{#snippet actions()}
			<nav
				aria-label="Date range selector"
				class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
			>
				{#each rangeOptions as opt (opt.value)}
					<a
						href={buildInsightsUrl({ range: opt.value })}
						aria-current={data.range === opt.value ? 'page' : undefined}
						class={cn(
							'inline-flex h-8 items-center rounded-[6px] px-2.5 text-[12px] font-medium transition-colors',
							data.range === opt.value
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
								: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
						)}
					>
						{opt.label}
					</a>
				{/each}
			</nav>

			<Button variant="primary" size="md" onclick={() => (addEvidenceOpen = true)}>
				<Plus class="size-4" />
				<span>Add career evidence</span>
			</Button>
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

	<!-- Submitted Cohort KPI Strip -->
	<section
		aria-label="Submitted cohort summary"
		class="grid grid-cols-2 divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] md:grid-cols-4 md:divide-x md:divide-y-0"
	>
		<div class="p-4 md:px-5 md:py-4">
			<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Submitted ({rangeTitle})</div>
			<div
				class="mt-1 font-display text-[31px] leading-none font-semibold text-[var(--text-primary)] tabular-nums md:text-[30px]"
			>
				{d.cohortSummary.submittedCount}
			</div>
			<p class="mt-1.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
				{#if d.periodComparison}
					{formatCountDelta(
						d.periodComparison.submittedCurrent,
						d.periodComparison.submittedPrior,
						'apps'
					)}
				{:else}
					{d.cohortSummary.savedExcludedCount} drafts excluded
				{/if}
			</p>
		</div>

		<div class="p-4 md:px-5 md:py-4">
			<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Meaningful response rate</div>
			<div
				class="mt-1 font-display text-[31px] leading-none font-semibold text-[var(--text-primary)] tabular-nums md:text-[30px]"
			>
				{d.cohortSummary.submittedCount > 0 ? `${d.cohortSummary.responseRatePct}%` : '—'}
			</div>
			<p class="mt-1.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
				{d.cohortSummary.meaningfulReplyCount} of {d.cohortSummary.submittedCount} replied
				{#if d.periodComparison}· prior {d.periodComparison.repliesPrior}{/if}
			</p>
		</div>

		<div class="p-4 md:px-5 md:py-4">
			<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Interview rate</div>
			<div
				class="mt-1 font-display text-[31px] leading-none font-semibold text-[var(--text-primary)] tabular-nums md:text-[30px]"
			>
				{d.cohortSummary.submittedCount > 0 ? `${d.cohortSummary.interviewRatePct}%` : '—'}
			</div>
			<p class="mt-1.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
				{d.cohortSummary.interviewPlusCount} reached interviews
				{#if d.periodComparison}· prior {d.periodComparison.interviewsPrior}{/if}
			</p>
		</div>

		<div class="p-4 md:px-5 md:py-4">
			<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Offers / Accepted</div>
			<div
				class="mt-1 font-display text-[31px] leading-none font-semibold tabular-nums md:text-[30px] {d
					.cohortSummary.offerCount > 0
					? 'text-[var(--chart-positive)]'
					: 'text-[var(--text-primary)]'}"
			>
				{d.cohortSummary.offerCount}
			</div>
			<p class="mt-1.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
				{d.activeOpportunitiesCount} active leads tracked separately
			</p>
		</div>
	</section>

	{#if d.cohortSummary.missingAppliedDateCount > 0 || d.cohortSummary.futureAppliedDateCount > 0}
		<p class="text-[12px] text-[var(--text-muted)]">
			Data hygiene note: {d.cohortSummary.savedExcludedCount} unsubmitted drafts excluded;
			{#if d.cohortSummary.missingAppliedDateCount > 0}
				{d.cohortSummary.missingAppliedDateCount} submitted record(s) lack an applied date;
			{/if}
			{#if d.cohortSummary.futureAppliedDateCount > 0}
				{d.cohortSummary.futureAppliedDateCount} future-dated record(s) excluded from past trends.
			{/if}
		</p>
	{/if}

	<!-- ROW 1: COMBO BAR+LINE CHART + TRUE TRAPEZOID FUNNEL -->
	<div class="grid grid-cols-1 gap-5 *:min-w-0 lg:grid-cols-12">
		<div class="lg:col-span-7">
			<ChartFrame
				title="Application Momentum"
				subtitle="Weekly submissions & pace curve ({rangeTitle}); * marks current partial week"
				asOf={d.today}
				hasTableToggle={true}
				bind:showTable={momentumTable}
				footnote="Strictly excludes saved drafts and undated entries."
			>
				<EChart
					height={255}
					ariaLabel="Weekly application submissions bar and pace line chart"
					buildOption={(t: ChartThemeTokens) => buildMomentumBarLineOption(d.weeklyTrend, t)}
				/>

				{#snippet table()}
					<div class="overflow-x-auto">
						<table class="w-full border-collapse text-left text-[12.5px]">
							<thead class="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
								<tr>
									<th class="py-2 pr-3 font-medium">Week start (ISO)</th>
									<th class="py-2 pr-3 font-medium">Week end</th>
									<th class="py-2 text-right font-medium">Submitted</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-[var(--border-hairline)]">
								{#each d.weeklyTrend as w (w.weekStart)}
									<tr>
										<td class="py-2 pr-3 font-mono text-[var(--text-primary)] tabular-nums">
											{w.weekStart}{w.isPartialWeek ? ' *' : ''}
										</td>
										<td class="py-2 pr-3 font-mono text-[var(--text-secondary)] tabular-nums">
											{w.weekEnd}
										</td>
										<td class="py-2 text-right font-mono font-semibold tabular-nums">{w.count}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/snippet}
			</ChartFrame>
		</div>

		<div class="lg:col-span-5">
			<ChartFrame
				title="Conversion Trajectory"
				subtitle="Cohort denominator: {d.cohortSummary.submittedCount} submitted ({d.cohortSummary
					.savedExcludedCount} drafts excluded)"
				asOf={d.today}
				footnote="{d.isSnapshotFunnel
					? 'Current-record snapshot. '
					: ''}{d.activeOpportunitiesCount} active leads stay outside this cohort."
			>
				{#if d.cohortSummary.submittedCount === 0}
					<EmptyState
						title="No submitted cohort yet"
						description="Mark an application submitted externally to populate conversion stages."
					/>
				{:else}
					<EChart
						height={215}
						ariaLabel="Application conversion funnel from submitted through offer"
						buildOption={(t: ChartThemeTokens) => buildConversionFunnelOption(d.funnel, t)}
					/>
					<div
						class="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[var(--border-hairline)] pt-3 text-[12px] sm:grid-cols-4"
					>
						{#each funnelMetrics as step (step.stage)}
							{const shortLabel = $derived(
								step.stage
									.replace(' Applications', '')
									.replace(' Response', ' replies')
									.replace(' Stage', '')
							)}
							<div>
								<div class="text-[var(--text-muted)]">{shortLabel}</div>
								<div class="font-semibold text-[var(--text-primary)] tabular-nums">
									{step.count}
									<span class="font-normal text-[var(--text-muted)]">({step.stepRatioLabel})</span>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</ChartFrame>
		</div>
	</div>

	<!-- ROW 2: HORIZONTAL GROUPED COUNTRY BARS + SPONSORSHIP DONUT -->
	<div class="grid grid-cols-1 gap-5 *:min-w-0 lg:grid-cols-12">
		<div class="lg:col-span-7">
			<ChartFrame
				title="Destination Intelligence"
				subtitle="Submitted applications, active leads, and confirmed visa sponsors by market (click bar to filter)"
				asOf={d.today}
				hasTableToggle={true}
				bind:showTable={geoTable}
				footnote="Active roles ({d.activeOpportunitiesCount}) shown separately from archived ({d.archivedOpportunitiesCount})."
			>
				{#if d.countryBreakdown.length === 0}
					<EmptyState
						title="No country records yet"
						description="Country distribution populates automatically from verified opportunities and applications."
					/>
				{:else}
					<EChart
						height={265}
						ariaLabel="Horizontal grouped bar chart by country for applications and active opportunities"
						buildOption={(t: ChartThemeTokens) => buildCountryBarsOption(d.countryBreakdown, t)}
						onItemClick={handleCountryChartClick}
					/>
				{/if}

				{#snippet table()}
					<div class="overflow-x-auto">
						<table class="w-full border-collapse text-left text-[12.5px]">
							<thead class="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
								<tr>
									<th class="py-2 pr-3 font-medium">Market</th>
									<th class="py-2 pr-3 text-right font-medium">Submitted</th>
									<th class="py-2 pr-3 text-right font-medium">Active</th>
									<th class="py-2 pr-3 text-right font-medium">Archived</th>
									<th class="py-2 text-right font-medium">Sponsor Confirmed</th>
								</tr>
							</thead>
							<tbody class="divide-y divide-[var(--border-hairline)]">
								{#each d.countryBreakdown as row (row.country)}
									<tr>
										<td class="py-2 pr-3 font-medium">
											<a
												href="/opportunities?country={encodeURIComponent(row.country)}"
												class="text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
											>
												{countryDisplayName(row.country)}
											</a>
										</td>
										<td class="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
											{row.apps}
										</td>
										<td class="py-2 pr-3 text-right font-mono tabular-nums">{row.activeJobs}</td>
										<td
											class="py-2 pr-3 text-right font-mono text-[var(--text-muted)] tabular-nums"
										>
											{row.archivedJobs}
										</td>
										<td
											class="py-2 text-right font-mono text-[var(--status-positive-fg)] tabular-nums"
										>
											{row.explicitSponsor}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/snippet}
			</ChartFrame>
		</div>

		<div class="lg:col-span-5">
			<ChartFrame
				title="Active Sponsorship Posture"
				subtitle="Visa sponsor distribution across {activeSponsorshipTotal} active non-archived leads"
				asOf={d.today}
				footnote="Unknown sponsorship never counts as confirmed."
			>
				{#if activeSponsorshipTotal === 0}
					<EmptyState
						title="No active leads tracked"
						description="Add opportunities to visualize visa sponsorship breakdown."
					/>
				{:else}
					<EChart
						height={265}
						ariaLabel="Donut chart showing visa sponsorship breakdown across active leads"
						buildOption={(t: ChartThemeTokens) =>
							buildSponsorshipDonutOption(d.sponsorshipBreakdown, t)
						}
					/>
				{/if}
			</ChartFrame>
		</div>
	</div>

	<!-- ROW 3: PREPARATION PRACTICE METRICS (HEATMAP + TRACK RADAR + 6-WEEK LINE) -->
	<section aria-labelledby="insights-prep-heading" class="space-y-4">
		<div class="flex flex-wrap items-baseline justify-between gap-2">
			<div>
				<h2
					id="insights-prep-heading"
					class="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]"
				>
					Preparation Practice Metrics ({rangeTitle})
				</h2>
				<p class="text-[12.5px] text-[var(--text-secondary)]">
					Self-reported confidence, logged sessions, and lifetime bank coverage (separate from
					applications)
				</p>
			</div>
			<a
				href="/preparation"
				class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
			>
				<span>Open Daily Preparation</span>
				<ArrowRight class="size-3.5" aria-hidden="true" />
			</a>
		</div>

		<div
			class="grid grid-cols-2 divide-y divide-[var(--border-hairline)] overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] md:grid-cols-4 md:divide-x md:divide-y-0"
		>
			<div class="p-4">
				<div class="text-[11.5px] font-medium text-[var(--text-muted)]">
					Attempts ({rangeTitle})
				</div>
				<div class="mt-1 font-display text-[28px] leading-none font-semibold tabular-nums">
					{p.totalAttempts}
				</div>
				<p class="mt-1 text-[11.5px] text-[var(--text-secondary)]">
					{p.uniqueItemsPracticed} unique item{p.uniqueItemsPracticed === 1 ? '' : 's'}
				</p>
			</div>

			<div class="p-4">
				<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Lifetime bank read</div>
				<div class="mt-1 font-display text-[28px] leading-none font-semibold tabular-nums">
					{p.practicedOverallCount}
					<span class="text-[15px] text-[var(--text-muted)]">/ {p.totalItems}</span>
				</div>
				<p class="mt-1 text-[11.5px] text-[var(--text-secondary)]">
					{p.totalItems > 0
						? `${Math.round((p.practicedOverallCount / p.totalItems) * 100)}%`
						: '0%'}
					covered
				</p>
			</div>

			<div class="p-4">
				<div class="text-[11.5px] font-medium text-[var(--text-muted)]">
					Self-reported confidence
				</div>
				<div class="mt-1 font-display text-[28px] leading-none font-semibold tabular-nums">
					{p.avgConfidence > 0 ? `${p.avgConfidence}/5` : '—'}
				</div>
				<p class="mt-1 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
					{#if p.confidenceDelta}
						{p.confidenceDelta.delta >= 0 ? '+' : ''}{p.confidenceDelta.delta} vs earlier ({
							p.confidenceDelta.earlierAvg
						}
						to {p.confidenceDelta.recentAvg})
					{:else}
						Across {p.totalAttempts} attempt{p.totalAttempts === 1 ? '' : 's'}
					{/if}
				</p>
			</div>

			<div class="p-4">
				<div class="text-[11.5px] font-medium text-[var(--text-muted)]">Review due</div>
				<div
					class="mt-1 font-display text-[28px] leading-none font-semibold tabular-nums {p.dueReviewCount >
					0
						? 'text-[var(--status-warning-fg)]'
						: 'text-[var(--text-primary)]'}"
				>
					{p.dueReviewCount}
				</div>
				<p class="mt-1 text-[11.5px] text-[var(--text-secondary)]">
					Active items flagged for review
				</p>
			</div>
		</div>

		<div class="grid grid-cols-1 gap-5 *:min-w-0 lg:grid-cols-12">
			<div class="lg:col-span-4">
				<ChartFrame
					title="30-Day Practice Cadence"
					subtitle="Daily practice calendar in {p.timezone}"
					asOf={p.today}
					footnote="Calculated strictly from attempt dates (excludes future dates)."
				>
					{#if p.totalAttempts === 0}
						<EmptyState
							title="No logged practice dates yet"
							description="Mark an item read or record a response in Preparation to start your cadence calendar."
						>
							{#snippet action()}
								<a
									href="/preparation"
									class="inline-flex h-8 items-center rounded-[var(--radius-control)] bg-[var(--brand)] px-3 text-[12px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)]"
								>
									Start practice
								</a>
							{/snippet}
						</EmptyState>
					{:else}
						<EChart
							height={235}
							ariaLabel="30-day preparation practice calendar heatmap"
							buildOption={(t: ChartThemeTokens) => buildPracticeHeatmapOption(p.heatmap30d, t)}
						/>
					{/if}
				</ChartFrame>
			</div>

			<div class="lg:col-span-4">
				<ChartFrame
					title="Track Read Coverage"
					subtitle="Percentage read across active tracks"
					hasTableToggle={true}
					bind:showTable={coverageTable}
				>
					{#if p.categoryBreakdown.length === 0}
						<EmptyState
							title="No categories configured"
							description="Add categories in Preparation."
						/>
					{:else}
						<EChart
							height={235}
							ariaLabel="Radar chart of lifetime read percentage per preparation category"
							buildOption={(t: ChartThemeTokens) =>
								buildCategoryRadarOrBarOption(p.categoryBreakdown, t)
							}
						/>
					{/if}

					{#snippet table()}
						<div class="overflow-x-auto">
							<table class="w-full border-collapse text-left text-[12.5px]">
								<thead class="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
									<tr>
										<th class="py-1.5 pr-2 font-medium">Category</th>
										<th class="py-1.5 pr-2 text-right font-medium">Read / Total</th>
										<th class="py-1.5 text-right font-medium">Attempts</th>
									</tr>
								</thead>
								<tbody class="divide-y divide-[var(--border-hairline)]">
									{#each p.categoryBreakdown as cat (cat.slug)}
										<tr>
											<td class="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
												{cat.label}
											</td>
											<td class="py-1.5 pr-2 text-right font-mono tabular-nums">
												{cat.practiced} / {cat.itemsTotal}
											</td>
											<td class="py-1.5 text-right font-mono tabular-nums">{cat.attempts}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{/snippet}
				</ChartFrame>
			</div>

			<div class="lg:col-span-4">
				<ChartFrame
					title="6-Week Practice Volume"
					subtitle="ISO-week attempts through {p.today}"
					footnote="Full 6-week window regardless of top summary selector."
				>
					<EChart
						height={235}
						ariaLabel="Six-week preparation attempts area line chart"
						buildOption={(t: ChartThemeTokens) =>
							buildWeeklyPracticeOption(p.weeklyPracticeTrend, t)
						}
					/>
				</ChartFrame>
			</div>
		</div>
	</section>

	<!-- CAREER EVIDENCE LIBRARY — Clean Unified DataTable (No clumsy walls) -->
	<DataTable
		title="Career Evidence Library"
		subtitle="Verified production systems and personal engineering proof used when tailoring."
		countLabel="{allEvidenceRows.length} items"
		isEmpty={allEvidenceRows.length === 0}
	>
		{#snippet toolbar()}
			<Button type="button" variant="secondary" size="sm" onclick={() => (addEvidenceOpen = true)}>
				<Plus class="size-3.5" />
				<span>Add evidence</span>
			</Button>
		{/snippet}

		{#snippet empty()}
			<EmptyState
				title="No career evidence recorded yet"
				description="Log concrete production achievements or systems projects to keep resume claims grounded."
			>
				{#snippet action()}
					<Button
						type="button"
						variant="primary"
						size="sm"
						onclick={() => (addEvidenceOpen = true)}
					>
						Add first evidence
					</Button>
				{/snippet}
			</EmptyState>
		{/snippet}

		{#snippet head()}
			<tr>
				<th>Title &amp; Summary</th>
				<th>Type &amp; Organization</th>
				<th>Verified Impact</th>
				<th>Tech Stack</th>
				<th class="text-right">Proof &amp; Action</th>
			</tr>
		{/snippet}

		{#snippet body()}
			{#each allEvidenceRows as item (item.id)}
				{const stack = $derived(parseTechStack(item.techStackJson))}
				<tr>
					<td class="max-w-md">
						<div class="font-semibold text-[var(--text-primary)]">{item.title}</div>
						<div class="mt-0.5 line-clamp-2 text-[12px] text-[var(--text-secondary)]">
							{item.summary}
						</div>
					</td>
					<td>
						<div class="flex flex-col items-start gap-1">
							<StatusBadge tone={item.groupTone}>{item.groupLabel}</StatusBadge>
							<span class="text-[12px] text-[var(--text-secondary)]">
								{item.organizationOrProject}
							</span>
						</div>
					</td>
					<td class="max-w-xs text-[12.5px] font-medium text-[var(--text-primary)]">
						{item.impactMetrics || '—'}
					</td>
					<td>
						{#if stack.length > 0}
							<span class="font-mono text-[11.5px] text-[var(--text-secondary)]">
								{stack.slice(0, 4).join(', ')}
							</span>
						{:else}
							<span class="text-[12px] text-[var(--text-muted)]">—</span>
						{/if}
					</td>
					<td class="text-right">
						<div class="inline-flex items-center justify-end gap-2">
							{#if safeExternalHref(item.url)}
								<a
									href={safeExternalHref(item.url) ?? undefined}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2 text-[11.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
								>
									<span>Verify</span>
									<ExternalLink class="size-3 text-[var(--text-muted)]" />
								</a>
							{/if}
							<form method="POST" action="?/deleteEvidence" {@attach enhance()}>
								<input type="hidden" name="evidenceId" value={item.id} />
								<Button type="submit" variant="ghost" size="sm" aria-label="Delete {item.title}">
									<Trash2 class="size-3.5 text-[var(--text-muted)]" />
								</Button>
							</form>
						</div>
					</td>
				</tr>
			{/each}
		{/snippet}

		{#snippet mobileCards()}
			{#each allEvidenceRows as item (item.id)}
				<div class="mobile-card space-y-2">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<div class="text-[14px] font-semibold text-[var(--text-primary)]">{item.title}</div>
							<div class="mt-0.5 text-[12px] text-[var(--text-secondary)]">
								{item.organizationOrProject} · {item.groupLabel}
							</div>
						</div>
						<form method="POST" action="?/deleteEvidence" {@attach enhance()}>
							<input type="hidden" name="evidenceId" value={item.id} />
							<Button type="submit" variant="ghost" size="sm" aria-label="Delete {item.title}">
								<Trash2 class="size-3.5 text-[var(--text-muted)]" />
							</Button>
						</form>
					</div>
					<p class="text-[12.5px] text-[var(--text-secondary)]">{item.summary}</p>
					{#if item.impactMetrics}
						<div class="text-[12px] font-medium text-[var(--text-primary)]">
							Impact: {item.impactMetrics}
						</div>
					{/if}
				</div>
			{/each}
		{/snippet}
	</DataTable>

	<!-- OPERATIONS: SECONDARY COLLAPSIBLE "DATA & AUDIT" SECTION -->
	<details
		id="audit"
		bind:open={opsOpen}
		class="group rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)]"
	>
		<summary
			class="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-4 text-[14px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<div>
				<span>Data &amp; Audit Operations</span>
				<span class="ml-2 text-[12.5px] font-normal text-[var(--text-muted)]">
					{d.syncRuns.length} sync runs · {d.reviewQueue.length} pending review ·
					{data.auditEntries.length} audit events
				</span>
			</div>
			<ChevronDown
				class="size-4 text-[var(--text-muted)] transition-transform duration-150 group-open:rotate-180"
			/>
		</summary>

		<div
			class="grid gap-6 border-t border-[var(--border-hairline)] p-5 *:min-w-0 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.4fr)]"
		>
			<DataTable
				title="Recent Sync & Review Status"
				subtitle="{d.reviewQueue.length} pending review items"
				isEmpty={d.syncRuns.length === 0}
			>
				{#snippet toolbar()}
					<a
						href="/settings?tab=import"
						class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>Reconcile in Settings</span>
						<ArrowRight class="size-3.5" aria-hidden="true" />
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
						<th class="text-right">Review</th>
						<th>Status</th>
					</tr>
				{/snippet}

				{#snippet body()}
					{#each d.syncRuns as run (run.id)}
						<tr>
							<td class="font-medium text-[var(--text-primary)]">{run.source}</td>
							<td class="font-mono text-[11.5px] text-[var(--text-secondary)] tabular-nums">
								{run.startedAt.slice(0, 16).replace('T', ' ')}
							</td>
							<td class="text-right font-mono text-[12px] tabular-nums">{run.recordsRead}</td>
							<td class="text-right font-mono text-[12px] tabular-nums">{run.reviewCount}</td>
							<td>
								<StatusBadge
									dot
									tone={
										run.status === 'completed'
											? 'positive'
											: run.status === 'failed'
												? 'critical'
												: 'warning'
									}
								>
									{run.status}
								</StatusBadge>
							</td>
						</tr>
					{/each}
				{/snippet}

				{#snippet mobileCards()}
					{#each d.syncRuns as run (run.id)}
						<div class="mobile-card flex items-center justify-between gap-2">
							<div>
								<div class="text-[13px] font-semibold text-[var(--text-primary)]">
									{run.source}
								</div>
								<div class="font-mono text-[11px] text-[var(--text-muted)]">
									{run.startedAt.slice(0, 16).replace('T', ' ')} · {run.recordsRead} read
								</div>
							</div>
							<StatusBadge dot tone={run.status === 'completed' ? 'positive' : 'warning'}>
								{run.status}
							</StatusBadge>
						</div>
					{/each}
				{/snippet}
			</DataTable>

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
							bind:value={entityFilter}
							onValueChange={applyEntityFilter}
							options={entityFilterOptions}
						/>
					</div>
				{/snippet}

				{#snippet empty()}
					<EmptyState
						title="No matching audit events"
						description="Mutations across entities appear here with actor attribution and timestamps."
					/>
				{/snippet}

				{#snippet head()}
					<tr>
						<th>Action</th>
						<th>Entity</th>
						<th>Actor</th>
						<th class="text-right">Timestamp (UTC)</th>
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
							<td><StatusBadge>{entry.actorType}</StatusBadge></td>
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
								<div
									class="truncate font-mono text-[12px] font-semibold text-[var(--text-primary)]"
								>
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
	</details>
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
