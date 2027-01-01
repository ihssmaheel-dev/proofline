<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		Archive,
		Bookmark,
		ChevronLeft,
		ChevronRight,
		ExternalLink,
		Plus,
		Search,
		SlidersHorizontal
	} from '@lucide/svelte';
	import OpportunityDetailPanel from '#lib/components/domain/OpportunityDetailPanel.svelte';
	import {
		OPPORTUNITY_STAGE_META,
		RECOMMENDATION_META,
		VISA_META,
		formatFreshnessLabel
	} from '#lib/components/domain/status-meta';
	import {
		Button,
		Checkbox,
		DataTable,
		Dialog,
		Drawer,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let selectedIds = $state<string[]>([]);
	let addOpen = $state(false);
	let showColumnsPopover = $state(false);
	let showStageCol = $state(true);
	let showFreshnessCol = $state(true);
	let columnsContainerEl = $state<HTMLDivElement | null>(null);

	let addWorkMode = $state('hybrid');
	let addVisaCategory = $state('unknown');
	let addVerificationTier = $state('verified_official');

	let countryFilter = $state('all');
	let visaFilter = $state('all');
	let freshnessFilter = $state('all');
	let sortFilter = $state('score');

	$effect(() => {
		countryFilter = data.filters.country;
		visaFilter = data.filters.visa;
		freshnessFilter = data.filters.freshness;
		sortFilter = data.filters.sort;
		if (page.url.searchParams.get('add') === '1') {
			addOpen = true;
			const nextParams = new URLSearchParams(page.url.search);
			nextParams.delete('add');
			const qs = nextParams.toString();
			void goto(qs ? `/opportunities?${qs}` : '/opportunities', {
				replace: true,
				reset: false
			});
		}
	});

	let drawerOpen = $derived(Boolean(data.selectedDetail));

	const stageTabs = [
		{ id: 'ready', label: 'Ready' },
		{ id: 'verify_first', label: 'Verify first' },
		{ id: 'saved', label: 'Saved' },
		{ id: 'applied', label: 'Applied' },
		{ id: 'archived', label: 'Archive' },
		{ id: 'all', label: 'All' }
	] as const;

	const countryOptions: SelectOption[] = [
		{ value: 'all', label: 'All countries' },
		{ value: 'SG', label: 'Singapore (SG)' },
		{ value: 'AE', label: 'UAE (AE)' },
		{ value: 'DE', label: 'Germany (DE)' },
		{ value: 'NL', label: 'Netherlands (NL)' },
		{ value: 'GB', label: 'United Kingdom (GB)' },
		{ value: 'JP', label: 'Japan (JP)' },
		{ value: 'SA', label: 'Saudi Arabia (SA)' },
		{ value: 'IN', label: 'India (IN)' }
	];

	const visaFilterOptions: SelectOption[] = [
		{ value: 'all', label: 'All visa' },
		{ value: 'explicit_role_sponsor', label: 'Role sponsor confirmed' },
		{ value: 'employer_possible', label: 'Employer may sponsor' },
		{ value: 'unknown', label: 'Unknown visa' },
		{ value: 'not_needed', label: 'Not required' },
		{ value: 'not_offered', label: 'No sponsorship' }
	];

	const freshnessOptions: SelectOption[] = [
		{ value: 'all', label: 'Any freshness' },
		{ value: '14d', label: 'Posted <= 14d' },
		{ value: '30d', label: 'Posted <= 30d' },
		{ value: 'stale', label: 'Older (> 30d)' },
		{ value: 'unknown', label: 'Unknown date' }
	];

	const sortOptions: SelectOption[] = [
		{ value: 'score_desc', label: 'Sort: Fit score' },
		{ value: 'checked_desc', label: 'Sort: Last checked' },
		{ value: 'posted_desc', label: 'Sort: Posted date' },
		{ value: 'company_asc', label: 'Sort: Company A-Z' }
	];

	const addWorkModeOptions: SelectOption[] = [
		{ value: 'hybrid', label: 'Hybrid' },
		{ value: 'remote', label: 'Remote' },
		{ value: 'onsite', label: 'Onsite' },
		{ value: 'unknown', label: 'Unknown' }
	];

	const addVisaOptions: SelectOption[] = [
		{ value: 'unknown', label: 'Unknown (verify first)' },
		{ value: 'explicit_role_sponsor', label: 'Role-level sponsorship confirmed' },
		{ value: 'employer_possible', label: 'Employer may sponsor' },
		{ value: 'relocation_only', label: 'Relocation only' },
		{ value: 'not_needed', label: 'Not required (domestic)' },
		{ value: 'not_offered', label: 'Not offered' }
	];

	const addTierOptions: SelectOption[] = [
		{ value: 'verified_official', label: 'Verified official portal' },
		{ value: 'verified_secondary', label: 'Verified secondary source' },
		{ value: 'unverified', label: 'Unverified' }
	];

	function buildFilterUrl(overrides: Record<string, string | number | null>) {
		const params = new URLSearchParams(page.url.search);
		params.delete('add');
		for (const [key, val] of Object.entries(overrides)) {
			if (val === null || val === '' || val === 'all') {
				if (key === 'stage' && val === 'all') {
					params.set('stage', 'all');
				} else {
					params.delete(key);
				}
			} else {
				params.set(key, String(val));
			}
		}
		if (!('page' in overrides) && !('selected' in overrides)) {
			params.delete('page');
		}
		const qs = params.toString();
		return qs ? `/opportunities?${qs}` : '/opportunities';
	}

	async function applyFilter(overrides: Record<string, string | number | null>) {
		await goto(buildFilterUrl(overrides), { reset: false });
	}

	function toggleRowSelection(id: string) {
		if (selectedIds.includes(id)) {
			selectedIds = selectedIds.filter((x) => x !== id);
		} else {
			selectedIds = [...selectedIds, id];
		}
	}

	function toggleAllVisible() {
		const visible = data.listing.items.map((i) => i.id);
		if (visible.length > 0 && visible.every((id) => selectedIds.includes(id))) {
			selectedIds = [];
		} else {
			selectedIds = visible;
		}
	}

	function handleWindowClick(e: MouseEvent) {
		if (!showColumnsPopover || !columnsContainerEl) return;
		if (e.target instanceof Node && !columnsContainerEl.contains(e.target)) {
			showColumnsPopover = false;
		}
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (showColumnsPopover && e.key === 'Escape') {
			showColumnsPopover = false;
		}
	}

	let hasActiveSecondaryFilters = $derived(
		Boolean(
			data.filters.q ||
			data.filters.country !== 'all' ||
			data.filters.visa !== 'all' ||
			data.filters.freshness !== 'all' ||
			data.filters.priority !== 'all'
		)
	);
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleWindowKeydown} />

<svelte:head>
	<title>Opportunities — Proofline</title>
</svelte:head>

<div class="space-y-4">
	<!-- Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
				Opportunities
			</h1>
			<p class="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
				{data.listing.stageCounts.ready} ready · {data.listing.stageCounts.verify_first} verify
				first · {data.listing.stageCounts.all} total tracked
			</p>
		</div>

		<Button variant="primary" size="sm" onclick={() => (addOpen = true)}>
			<Plus class="size-3.5" />
			<span>Add opportunity</span>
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

	<!-- Underline Stage Tabs -->
	<div
		role="tablist"
		aria-label="Opportunity pipeline views"
		class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)]"
	>
		{#each stageTabs as tab (tab.id)}
			{const active = $derived(data.filters.stage === tab.id)}
			{const count = $derived(data.listing.stageCounts[tab.id])}
			<a
				href={buildFilterUrl({ stage: tab.id, selected: null })}
				role="tab"
				aria-selected={active}
				class="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[12.5px] font-medium {active
					? 'border-[var(--text-primary)] text-[var(--text-primary)]'
					: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}"
			>
				<span>{tab.label}</span>
				<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">{count}</span>
			</a>
		{/each}
	</div>

	<!-- Filter & Search Bar using Custom Components -->
	<form
		onsubmit={(e) => {
			e.preventDefault();
			const input = e.currentTarget.querySelector<HTMLInputElement>('input[name="q"]');
			void applyFilter({ q: input?.value ?? '' });
		}}
		class="flex flex-wrap items-center gap-2"
	>
		<div class="min-w-[200px] flex-1">
			<Input
				name="q"
				type="search"
				defaultValue={data.filters.q}
				placeholder="Search company, role, city, or stack..."
				aria-label="Search opportunities"
			>
				{#snippet leadingIcon()}
					<Search class="size-3.5" />
				{/snippet}
			</Input>
		</div>

		<div class="w-[calc(50%-0.25rem)] sm:w-[158px]">
			<Select
				ariaLabel="Filter by country"
				bind:value={countryFilter}
				options={countryOptions}
				onValueChange={(v: string) => void applyFilter({ country: v })}
			/>
		</div>

		<div class="w-[calc(50%-0.25rem)] sm:w-[178px]">
			<Select
				ariaLabel="Filter by visa status"
				bind:value={visaFilter}
				options={visaFilterOptions}
				onValueChange={(v: string) => void applyFilter({ visa: v })}
			/>
		</div>

		<div class="w-[calc(50%-0.25rem)] sm:w-[152px]">
			<Select
				ariaLabel="Filter by freshness"
				bind:value={freshnessFilter}
				options={freshnessOptions}
				onValueChange={(v: string) => void applyFilter({ freshness: v })}
			/>
		</div>

		<div class="w-[calc(50%-0.25rem)] sm:w-[164px]">
			<Select
				ariaLabel="Sort opportunities"
				bind:value={sortFilter}
				options={sortOptions}
				onValueChange={(v: string) => void applyFilter({ sort: v })}
			/>
		</div>

		<div bind:this={columnsContainerEl} class="relative hidden md:block">
			<Button
				variant="secondary"
				size="md"
				aria-expanded={showColumnsPopover}
				onclick={() => (showColumnsPopover = !showColumnsPopover)}
			>
				<SlidersHorizontal class="size-3.5" aria-hidden="true" />
				<span>Columns</span>
			</Button>
			{#if showColumnsPopover}
				<div
					class="absolute right-0 z-20 mt-1.5 w-48 space-y-2 rounded-[var(--radius-panel)] border border-[var(--border-control)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-md)]"
				>
					<Checkbox bind:checked={showFreshnessCol} label="Show freshness" />
					<Checkbox bind:checked={showStageCol} label="Show stage" />
				</div>
			{/if}
		</div>

		{#if hasActiveSecondaryFilters}
			<Button
				variant="ghost"
				size="md"
				onclick={() =>
					applyFilter({ q: null, country: null, visa: null, freshness: null, priority: null })
				}
			>
				Clear filters
			</Button>
		{/if}
	</form>

	<!-- Bulk Selection Action Bar -->
	{#if selectedIds.length > 0}
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-2 text-[12.5px]"
		>
			<span class="font-medium text-[var(--accent)] tabular-nums">
				{selectedIds.length} role{selectedIds.length === 1 ? '' : 's'} selected
			</span>
			<div class="flex items-center gap-2">
				<form
					method="POST"
					action="?/bulkStage"
					{@attach enhance(() => {
						return async ({ update }) => {
							selectedIds = [];
							await update({ navigate: false });
						};
					})}
				>
					{#each selectedIds as id (id)}
						<input type="hidden" name="jobIds" value={id} />
					{/each}
					<input type="hidden" name="targetStage" value="saved" />
					<Button type="submit" variant="secondary" size="sm">
						<Bookmark class="size-3.5" />
						<span>Save selected</span>
					</Button>
				</form>
				<form
					method="POST"
					action="?/bulkStage"
					{@attach enhance(() => {
						return async ({ update }) => {
							selectedIds = [];
							await update({ navigate: false });
						};
					})}
				>
					{#each selectedIds as id (id)}
						<input type="hidden" name="jobIds" value={id} />
					{/each}
					<input type="hidden" name="targetStage" value="archived" />
					<Button type="submit" variant="danger" size="sm">
						<Archive class="size-3.5" />
						<span>Archive selected</span>
					</Button>
				</form>
				<Button variant="ghost" size="sm" onclick={() => (selectedIds = [])}>Clear</Button>
			</div>
		</div>
	{/if}

	<!-- Table View (Desktop/Tablet DataTable) & Native Mobile Card Stack (390px) -->
	<DataTable isEmpty={data.listing.items.length === 0}>
		{#snippet empty()}
			<EmptyState
				title="No opportunities match this view"
				description="Adjust your stage tab or filters, or add a new role lead to verify."
			>
				{#snippet action()}
					<Button variant="primary" onclick={() => (addOpen = true)}>Add opportunity</Button>
				{/snippet}
			</EmptyState>
		{/snippet}

		{#snippet head()}
			<tr>
				<th class="w-10">
					<Checkbox
						ariaLabel="Select all visible opportunities"
						checked={
							data.listing.items.length > 0 &&
							data.listing.items.every((i) => selectedIds.includes(i.id))
						}
						onCheckedChange={() => toggleAllVisible()}
					/>
				</th>
				<th>Company &amp; role</th>
				<th>Location</th>
				<th>Score &amp; fit</th>
				<th>Visa</th>
				{#if showFreshnessCol}
					<th class="hidden lg:table-cell">Freshness</th>
				{/if}
				{#if showStageCol}
					<th>Stage</th>
				{/if}
				<th class="text-right">Actions</th>
			</tr>
		{/snippet}

		{#snippet body()}
			{#each data.listing.items as role (role.id)}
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
				{const stageMeta = $derived(
					OPPORTUNITY_STAGE_META[role.opportunityStage] ?? {
						label: role.opportunityStage,
						tone: 'neutral' as const
					}
				)}
				{const safeHref = $derived(safeExternalHref(role.officialUrl))}
				<tr class={data.selectedDetail?.job.id === role.id ? 'bg-[var(--accent-soft)]' : ''}>
					<td>
						<Checkbox
							ariaLabel="Select {role.title} at {role.companyName}"
							checked={selectedIds.includes(role.id)}
							onCheckedChange={() => toggleRowSelection(role.id)}
						/>
					</td>
					<td class="max-w-[380px] min-w-[230px]">
						<div class="min-w-0">
							<button
								type="button"
								onclick={() => applyFilter({ selected: role.id })}
								class="line-clamp-2 max-w-full text-left leading-snug font-medium text-[var(--text-primary)] hover:underline"
							>
								{role.title}
							</button>
							<div class="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
								{role.companyName}
							</div>
						</div>
					</td>
					<td class="text-[12.5px] whitespace-nowrap text-[var(--text-secondary)]">
						<div class="text-[var(--text-primary)]">
							{role.city ? `${role.city}, ` : ''}{role.country}
						</div>
						<div class="text-[11.5px] text-[var(--text-muted)] capitalize">
							{role.workMode}
						</div>
					</td>
					<td class="whitespace-nowrap">
						<div class="flex items-center gap-2">
							<span
								class="font-mono text-[13px] font-semibold text-[var(--text-primary)] tabular-nums"
							>
								{role.priorityScore}
							</span>
							<span
								class="text-[12px] font-medium {recMeta.tone === 'positive'
									? 'text-[var(--status-positive-fg)]'
									: recMeta.tone === 'warning'
										? 'text-[var(--status-warning-fg)]'
										: recMeta.tone === 'critical'
											? 'text-[var(--status-critical-fg)]'
											: 'text-[var(--text-secondary)]'}"
							>
								{recMeta.label}
							</span>
						</div>
					</td>
					<td class="whitespace-nowrap">
						<StatusBadge dot tone={visaMeta.tone}>{visaMeta.label}</StatusBadge>
					</td>
					{#if showFreshnessCol}
						<td
							class="hidden font-mono text-[12px] whitespace-nowrap text-[var(--text-secondary)] tabular-nums lg:table-cell"
						>
							<div>{formatFreshnessLabel(role.postedAt, role.freshnessText)}</div>
							{#if role.checkedAt}
								<div class="text-[11px] text-[var(--text-muted)]">
									Chk {role.checkedAt.slice(0, 10)}
								</div>
							{/if}
						</td>
					{/if}
					{#if showStageCol}
						<td class="whitespace-nowrap">
							<StatusBadge dot tone={stageMeta.tone}>{stageMeta.label}</StatusBadge>
						</td>
					{/if}
					<td class="text-right whitespace-nowrap">
						<div class="inline-flex items-center gap-1.5">
							<Button variant="ghost" size="sm" onclick={() => applyFilter({ selected: role.id })}>
								Inspect
							</Button>
							{#if safeHref}
								<a
									href={safeHref}
									target="_blank"
									rel="noopener noreferrer"
									aria-label="Open official URL for {role.title}"
									class="inline-flex size-7 items-center justify-center rounded-[var(--radius-xs)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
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
			{#each data.listing.items as role (role.id)}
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
				{const stageMeta = $derived(
					OPPORTUNITY_STAGE_META[role.opportunityStage] ?? {
						label: role.opportunityStage,
						tone: 'neutral' as const
					}
				)}
				<button
					type="button"
					onclick={() => applyFilter({ selected: role.id })}
					class="mobile-card flex w-full items-start justify-between gap-3 text-left transition-transform active:scale-[0.99]"
				>
					<div class="min-w-0 flex-1">
						<div
							class="line-clamp-2 text-[14px] leading-snug font-semibold text-[var(--text-primary)]"
						>
							{role.title}
						</div>
						<div class="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
							{role.companyName} · {role.city ? `${role.city}, ` : ''}{role.country} ({
								role.workMode
							})
						</div>
						<div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
							<StatusBadge dot tone={visaMeta.tone}>{visaMeta.label}</StatusBadge>
							<span
								class="text-[11.5px] font-medium {recMeta.tone === 'positive'
									? 'text-[var(--status-positive-fg)]'
									: recMeta.tone === 'warning'
										? 'text-[var(--status-warning-fg)]'
										: 'text-[var(--text-secondary)]'}"
							>
								{recMeta.label}
							</span>
							<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
								{formatFreshnessLabel(role.postedAt, role.freshnessText)}
							</span>
						</div>
					</div>
					<div class="flex shrink-0 flex-col items-end gap-1.5">
						<span
							class="font-mono text-[14px] font-semibold text-[var(--text-primary)] tabular-nums"
						>
							{role.priorityScore}
						</span>
						<StatusBadge dot tone={stageMeta.tone}>{stageMeta.label}</StatusBadge>
					</div>
				</button>
			{/each}
		{/snippet}

		{#snippet footer()}
			<div
				class="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-[12.5px] text-[var(--text-secondary)]"
			>
				<span class="font-mono tabular-nums">
					Page {data.listing.pagination.page} of {data.listing.pagination.totalPages} ({
						data.listing.pagination.total
					}
					roles)
				</span>
				<div class="flex items-center gap-2">
					<Button
						variant="secondary"
						size="sm"
						disabled={data.listing.pagination.page <= 1}
						onclick={() => applyFilter({ page: data.listing.pagination.page - 1 })}
					>
						<ChevronLeft class="size-4" />
						<span>Prev</span>
					</Button>
					<Button
						variant="secondary"
						size="sm"
						disabled={data.listing.pagination.page >= data.listing.pagination.totalPages}
						onclick={() => applyFilter({ page: data.listing.pagination.page + 1 })}
					>
						<span>Next</span>
						<ChevronRight class="size-4" />
					</Button>
				</div>
			</div>
		{/snippet}
	</DataTable>
</div>

<!-- Right-side Detail Drawer (Desktop) / Bottom Sheet (Mobile) -->
<Drawer
	open={drawerOpen}
	title={data.selectedDetail?.company.name ?? 'Opportunity detail'}
	subtitle={data.selectedDetail?.job.title ?? ''}
	onClose={() => applyFilter({ selected: null })}
>
	{#snippet headerActions()}
		{#if data.selectedDetail}
			<a
				href="/opportunities/{data.selectedDetail.job.id}"
				class="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--border-control)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
			>
				Full view
			</a>
		{/if}
	{/snippet}
	{#if data.selectedDetail}
		<OpportunityDetailPanel
			detail={data.selectedDetail}
			todayIso={data.todayIso}
			defaultResumeVersion={data.defaultResumeVersion}
		/>
	{/if}
</Drawer>

<!-- Add Opportunity Dialog -->
<Dialog bind:open={addOpen} title="Add opportunity lead" maxWidth="md:max-w-xl">
	<form
		method="POST"
		action="?/createJob"
		{@attach enhance(() => {
			return async ({ update, result }) => {
				await update({ navigate: false });
				if (result.type === 'success') addOpen = false;
			};
		})}
		class="space-y-3.5"
	>
		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="add-company"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Company
				</label>
				<Input id="add-company" name="companyName" required />
			</div>
			<div>
				<label
					for="add-title"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Role title
				</label>
				<Input id="add-title" name="title" required />
			</div>
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<div>
				<label
					for="add-country"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Country (ISO)
				</label>
				<Input id="add-country" name="country" required placeholder="SG, AE, DE, IN" />
			</div>
			<div>
				<label
					for="add-city"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					City
				</label>
				<Input id="add-city" name="city" placeholder="Singapore, Dubai..." />
			</div>
			<div>
				<label
					for="add-mode"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Work mode
				</label>
				<Select
					id="add-mode"
					name="workMode"
					bind:value={addWorkMode}
					options={addWorkModeOptions}
				/>
			</div>
		</div>

		<div>
			<label for="add-url" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Official posting URL
			</label>
			<Input id="add-url" name="officialUrl" type="url" placeholder="https://..." />
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="add-visa"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Visa evidence category
				</label>
				<Select
					id="add-visa"
					name="visaCategory"
					bind:value={addVisaCategory}
					options={addVisaOptions}
				/>
			</div>
			<div>
				<label
					for="add-tier"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Verification tier
				</label>
				<Select
					id="add-tier"
					name="verificationTier"
					bind:value={addVerificationTier}
					options={addTierOptions}
				/>
			</div>
		</div>

		<div>
			<label
				for="add-visa-evidence"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Visa evidence snippet
			</label>
			<Input
				id="add-visa-evidence"
				name="visaEvidence"
				placeholder="Quote or observation from official posting"
			/>
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="add-stack"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Technical stack
				</label>
				<Input
					id="add-stack"
					name="technicalFitText"
					placeholder="TypeScript, Node.js, PostgreSQL, React..."
				/>
			</div>
			<div>
				<label
					for="add-posted"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Posted date
				</label>
				<Input id="add-posted" name="postedAt" type="date" mono />
			</div>
		</div>

		<div>
			<label for="add-why" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Why it fits
			</label>
			<Textarea id="add-why" name="whyItFits" rows={2} />
		</div>

		<div class="flex justify-end gap-2 pt-2">
			<Button variant="ghost" onclick={() => (addOpen = false)}>Cancel</Button>
			<Button type="submit" variant="primary">Create opportunity</Button>
		</div>
	</form>
</Dialog>
