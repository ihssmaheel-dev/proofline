<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import {
		Archive,
		ArchiveRestore,
		ArrowLeft,
		CheckCircle2,
		ChevronDown,
		ChevronUp,
		Circle,
		Plus,
		RotateCcw
	} from '@lucide/svelte';
	import {
		Button,
		Checkbox,
		Dialog,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { cn } from '#lib/utils/cn';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let searchDraft = $state('');
	let statusFilter = $state('all');
	let dayFilter = $state('all');

	let expandedIds = $state<Record<string, boolean>>({});
	let noteOpenIds = $state<Record<string, boolean>>({});

	let addItemOpen = $state(false);
	let addCategoryOpen = $state(false);

	let newCategory = $state('behavioral');
	let newAssignToday = $state(false);
	let newCatDaily = $state(true);

	$effect(() => {
		searchDraft = data.filters.q;
		statusFilter = data.filters.status;
		dayFilter = data.filters.dayNumber ? String(data.filters.dayNumber) : 'all';
	});

	// Auto-expand an explicitly linked item (?item=...) and ensure selected default category exists
	$effect(() => {
		const target = data.selectedDetail?.item.stableId;
		if (target && !expandedIds[target]) {
			expandedIds = { ...expandedIds, [target]: true };
		}
	});

	$effect(() => {
		if (!data.categories.some((c) => c.slug === newCategory) && data.categories[0]) {
			newCategory = data.categories[0].slug;
		}
	});

	function categoryLabel(slug: string): string {
		return data.categories.find((c) => c.slug === slug)?.label ?? slug;
	}

	function toggleExpand(stableId: string) {
		expandedIds = { ...expandedIds, [stableId]: !expandedIds[stableId] };
	}

	function toggleNotePanel(stableId: string) {
		noteOpenIds = { ...noteOpenIds, [stableId]: !noteOpenIds[stableId] };
	}

	function buildQuery(overrides: {
		category?: string | null;
		status?: string | null;
		day?: string | null;
		q?: string | null;
		cursor?: string | null;
		item?: string | null;
		from?: string | null;
	}): string {
		const params = new URLSearchParams();
		const cat = overrides.category !== undefined ? overrides.category : data.filters.category;
		const st = overrides.status !== undefined ? overrides.status : data.filters.status;
		const day =
			overrides.day !== undefined
				? overrides.day
				: data.filters.dayNumber
					? String(data.filters.dayNumber)
					: null;
		const q = overrides.q !== undefined ? overrides.q : data.filters.q;
		const cursor = overrides.cursor !== undefined ? overrides.cursor : null;
		const item = overrides.item !== undefined ? overrides.item : null;
		const from = overrides.from !== undefined ? overrides.from : data.filters.from;

		if (cat && cat !== 'all') params.set('category', cat);
		if (st && st !== 'all') params.set('status', st);
		if (day && day !== 'all') params.set('day', day);
		if (q && q.trim()) params.set('q', q.trim());
		if (cursor) params.set('cursor', cursor);
		if (item) params.set('item', item);
		if (from === 'today') params.set('from', 'today');

		const qs = params.toString();
		return qs ? `/preparation?${qs}` : '/preparation';
	}

	function buildAction(actionName: string): string {
		const params = new URLSearchParams();
		if (data.filters.category && data.filters.category !== 'all') {
			params.set('category', data.filters.category);
		}
		if (data.filters.status && data.filters.status !== 'all') {
			params.set('status', data.filters.status);
		}
		if (data.filters.dayNumber) params.set('day', String(data.filters.dayNumber));
		if (data.filters.q) params.set('q', data.filters.q);
		if (data.filters.from === 'today') params.set('from', 'today');
		if (data.selectedDetail?.item.stableId) {
			params.set('item', data.selectedDetail.item.stableId);
		}
		const qs = params.toString();
		return qs ? `?/${actionName}&${qs}` : `?/${actionName}`;
	}

	const statusOptions: SelectOption[] = [
		{ value: 'all', label: 'All items' },
		{ value: 'unread', label: 'Unread' },
		{ value: 'read', label: 'Read' },
		{ value: 'review', label: 'Needs review' },
		{ value: 'archived', label: 'Archived' }
	];

	const dayOptions: SelectOption[] = [
		{ value: 'all', label: 'All days' },
		...Array.from({ length: 30 }, (_, i) => ({
			value: String(i + 1),
			label: `Day ${i + 1}`
		}))
	];

	let categoryOptions: SelectOption[] = $derived(
		data.categories.map((c) => ({ value: c.slug, label: c.label }))
	);

	let evidenceOptions: SelectOption[] = $derived([
		{ value: '', label: 'Optional proof link...' },
		...data.availableEvidence.map((ev) => ({
			value: ev.id,
			label: `${ev.title} (${ev.organizationOrProject})`
		}))
	]);

	let todayAssignByItemId = $derived(
		new Map(data.todayPrep.assignments.map((a) => [a.prepItemId, a]))
	);

	// Ensure a linked item (?item=...) stays rendered at the top even if filtered page misses it
	let visibleItems = $derived.by(() => {
		const list = data.itemsPage.items;
		const linked = data.selectedDetail?.item;
		if (!linked) return list;
		if (list.some((it) => it.id === linked.id)) return list;
		return [linked, ...list];
	});
</script>

<svelte:head>
	<title>Preparation — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<!-- Clean Page Header matching Opportunities & Contacts -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			{#if data.filters.from === 'today'}
				<a
					href="/today"
					class="mb-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
				>
					<ArrowLeft class="size-3.5" />
					<span>Back to Today</span>
				</a>
			{/if}
			<h1
				class="sr-only text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:not-sr-only"
			>
				Daily Preparation
			</h1>
			<p class="text-[12.5px] text-[var(--text-secondary)]">
				<span class="font-mono font-medium text-[var(--text-primary)] tabular-nums">
					{data.summary.practicedOverallCount} / {data.summary.totalItems}
				</span>
				read · Check answers quickly and check them off as you go.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<Button type="button" variant="secondary" size="sm" onclick={() => (addCategoryOpen = true)}>
				<Plus class="size-3.5" />
				<span>Add category</span>
			</Button>
			<Button type="button" variant="primary" size="sm" onclick={() => (addItemOpen = true)}>
				<Plus class="size-3.5" />
				<span>Add Q&amp;A</span>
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

	{#if form?.message}
		<div
			class="rounded-[var(--radius-control)] border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2 text-[12.5px] text-[var(--status-positive-fg)]"
		>
			{form.message}
		</div>
	{/if}

	<!-- Clean Category Tabs (includes built-in & custom categories) -->
	<nav
		aria-label="Preparation categories"
		class="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] pb-px"
	>
		<a
			href={buildQuery({ category: 'all', cursor: null, item: null })}
			aria-current={data.filters.category === 'all' ? 'page' : undefined}
			class={cn(
				'-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
				data.filters.category === 'all'
					? 'border-[var(--text-primary)] text-[var(--text-primary)]'
					: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
			)}
		>
			All
		</a>
		{#each data.categories as cat (cat.slug)}
			{const active = $derived(data.filters.category === cat.slug)}
			<a
				href={buildQuery({ category: cat.slug, cursor: null, item: null })}
				aria-current={active ? 'page' : undefined}
				class={cn(
					'-mb-px shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
					active
						? 'border-[var(--text-primary)] text-[var(--text-primary)]'
						: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
				)}
			>
				{cat.label}
			</a>
		{/each}
	</nav>

	<!-- Single Clean Filter Toolbar -->
	<form
		onsubmit={(e) => {
			e.preventDefault();
			void goto(
				buildQuery({
					q: searchDraft,
					status: statusFilter,
					day: dayFilter,
					cursor: null,
					item: null
				})
			);
		}}
		class="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_150px_130px_auto]"
	>
		<Input
			id="prep-search"
			aria-label="Search questions and answers"
			placeholder="Search question, topic, or ID..."
			bind:value={searchDraft}
		/>
		<Select
			id="prep-status-filter"
			ariaLabel="Filter by read status"
			bind:value={statusFilter}
			onValueChange={(v: string) => {
				statusFilter = v;
				void goto(buildQuery({ status: v, cursor: null, item: null }));
			}}
			options={statusOptions}
		/>
		<Select
			id="prep-day-filter"
			ariaLabel="Filter by day"
			bind:value={dayFilter}
			onValueChange={(v: string) => {
				dayFilter = v;
				void goto(buildQuery({ day: v, cursor: null, item: null }));
			}}
			options={dayOptions}
		/>
		<div class="flex items-center gap-2">
			<Button type="submit" variant="secondary" size="md">Filter</Button>
			{#if data.filters.q || data.filters.status !== 'all' || data.filters.dayNumber}
				<a
					href={buildQuery({
						category: data.filters.category,
						status: 'all',
						day: 'all',
						q: '',
						cursor: null,
						item: null
					})}
					class="px-2 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
				>
					Reset
				</a>
			{/if}
		</div>
	</form>

	<!-- Light Today's Queue Bar -->
	{#if data.todayPrep.assignments.length > 0}
		<div
			class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 py-2.5"
		>
			<div class="flex flex-wrap items-center gap-2">
				<span class="text-[12px] font-semibold text-[var(--text-primary)]">
					Today ({data.todayPrep.assignments.filter((a) => a.task.status === 'done').length}/{
						data.todayPrep.assignments.length
					})
				</span>
				{#each data.todayPrep.assignments as a (a.id)}
					<button
						type="button"
						onclick={() => {
							expandedIds = { ...expandedIds, [a.item.stableId]: true };
							const rowEl = document.getElementById(`prep-row-${a.item.stableId}`);
							rowEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
						}}
						class={cn(
							'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
							a.task.status === 'done'
								? 'border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)]'
								: 'border-[var(--border-control)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
						)}
					>
						{#if a.task.status === 'done'}
							<CheckCircle2 class="size-3" />
						{/if}
						<span>{categoryLabel(a.item.category)}</span>
					</button>
				{/each}
			</div>
			<a
				href="/settings/import"
				class="text-[12px] font-medium text-[var(--accent)] hover:underline"
			>
				Import JSON bank →
			</a>
		</div>
	{/if}

	<!-- Clean Unified Q&A Reading List -->
	{#if visibleItems.length === 0}
		<div
			class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-6 shadow-[var(--shadow-sm)]"
		>
			<EmptyState
				title={
					data.summary.totalItems === 0 && !data.filters.archived
						? 'No questions added yet'
						: 'No questions match this filter'
				}
				description={
					data.summary.totalItems === 0 && !data.filters.archived
						? 'Add your first Q&A above or import your Interview Bank JSON from Settings.'
						: 'Try another category, status, or search term.'
				}
			>
				{#snippet action()}
					<div class="flex flex-wrap items-center justify-center gap-2">
						<Button type="button" variant="primary" size="md" onclick={() => (addItemOpen = true)}>
							<Plus class="size-4" />
							<span>Add Q&amp;A</span>
						</Button>
						{#if data.summary.totalItems === 0}
							<a
								href="/settings/import"
								class="inline-flex h-9 items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
							>
								Import bank
							</a>
						{/if}
					</div>
				{/snippet}
			</EmptyState>
		</div>
	{:else}
		<section
			aria-label="Preparation questions and answers"
			class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
		>
			<ul class="divide-y divide-[var(--border-hairline)]">
				{#each visibleItems as item (item.id)}
					{const isExpanded = $derived(Boolean(expandedIds[item.stableId]))}
					{const isRead = $derived(Boolean(item.lastAttemptedAt) && !item.needsReview)}
					{const assignRow = $derived(todayAssignByItemId.get(item.id) ?? null)}
					{const noteOpen = $derived(Boolean(noteOpenIds[item.stableId]))}

					<li id="prep-row-{item.stableId}" class="px-4 py-3.5 transition-colors md:px-5">
						<div class="flex items-start gap-3">
							<!-- 1-Click Read Checkbox -->
							<form
								method="POST"
								action={buildAction('toggleRead')}
								{@attach enhance(() => {
									return async ({ update }) => {
										await update({ reset: false, navigate: false });
									};
								})}
							>
								<input type="hidden" name="prepItemId" value={item.id} />
								<input type="hidden" name="prepAssignmentId" value={assignRow?.id ?? ''} />
								<input type="hidden" name="read" value={isRead ? 'false' : 'true'} />
								<button
									type="submit"
									aria-label={
										isRead ? `Mark ${item.stableId} unread` : `Mark ${item.stableId} as read`
									}
									class="mt-0.5 inline-flex size-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--accent)]"
								>
									{#if isRead}
										<CheckCircle2 class="size-5 text-[var(--status-positive-fg)]" />
									{:else}
										<Circle class="size-5" />
									{/if}
								</button>
							</form>

							<!-- Main Question Content -->
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-start justify-between gap-2">
									<div class="min-w-0 flex-1 space-y-1">
										<div
											class="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-muted)]"
										>
											<span class="font-medium text-[var(--text-secondary)]">
												{categoryLabel(item.category)}
											</span>
											<span>·</span>
											<span class="font-mono tabular-nums">Day {item.dayNumber}</span>
											<span>·</span>
											<span class="font-mono">{item.stableId}</span>
											<span>·</span>
											<span class="font-mono tabular-nums">{item.estimatedMinutes}m</span>
											{#if item.needsReview}
												<StatusBadge tone="warning">Review soon</StatusBadge>
											{:else if isRead}
												<StatusBadge tone="positive">Read</StatusBadge>
											{/if}
											{#if item.isArchived}
												<StatusBadge tone="neutral">Archived</StatusBadge>
											{/if}
										</div>

										<button
											type="button"
											onclick={() => toggleExpand(item.stableId)}
											aria-expanded={isExpanded}
											class="w-full text-left text-[14px] leading-relaxed font-medium text-[var(--text-primary)] hover:text-[var(--accent)]"
										>
											{item.prompt}
										</button>
									</div>

									<Button
										type="button"
										variant="secondary"
										size="sm"
										onclick={() => toggleExpand(item.stableId)}
									>
										<span>{isExpanded ? 'Hide answer' : 'View answer'}</span>
										{#if isExpanded}
											<ChevronUp class="size-3.5" />
										{:else}
											<ChevronDown class="size-3.5" />
										{/if}
									</Button>
								</div>

								<!-- Clean Revealed Answer Area -->
								{#if isExpanded}
									<div
										class="mt-3 space-y-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-3.5"
									>
										{#if item.suggestedAnswer}
											<div class="space-y-1">
												<div
													class="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase"
												>
													Answer
												</div>
												<p
													class="text-[13.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]"
												>
													{item.suggestedAnswer}
												</p>
											</div>
										{/if}

										{#if item.examplesText}
											<div class="space-y-1">
												<div
													class="text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase"
												>
													Examples ({item.language ?? 'Code'})
												</div>
												<div
													class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-2.5 font-mono text-[12px] whitespace-pre-wrap text-[var(--text-primary)]"
												>
													{item.examplesText}
												</div>
											</div>
										{/if}

										{#if item.ruleText}
											<p class="text-[12.5px] text-[var(--text-secondary)]">
												<span class="font-medium text-[var(--text-primary)]">Rule:</span>
												{item.ruleText}
											</p>
										{/if}

										{#if item.completionGuidance}
											<p class="text-[13px] leading-relaxed text-[var(--text-primary)]">
												{item.completionGuidance}
											</p>
										{/if}

										{#if item.followUp}
											<p
												class="border-t border-[var(--border-hairline)] pt-2 text-[12.5px] text-[var(--text-secondary)]"
											>
												<span class="font-medium text-[var(--text-primary)]">Follow-up:</span>
												{item.followUp}
											</p>
										{/if}

										<!-- Simple One-Click Action Bar -->
										<div
											class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5"
										>
											<div class="flex flex-wrap items-center gap-2">
												<form
													method="POST"
													action={buildAction('toggleRead')}
													{@attach enhance(() => {
														return async ({ update }) => {
															await update({ reset: false, navigate: false });
														};
													})}
												>
													<input type="hidden" name="prepItemId" value={item.id} />
													<input
														type="hidden"
														name="prepAssignmentId"
														value={assignRow?.id ?? ''}
													/>
													<input type="hidden" name="read" value={isRead ? 'false' : 'true'} />
													<Button
														type="submit"
														variant={isRead ? 'secondary' : 'primary'}
														size="sm"
													>
														<CheckCircle2 class="size-3.5" />
														<span>{isRead ? 'Read ✓ (Undo)' : 'I read this'}</span>
													</Button>
												</form>

												<form
													method="POST"
													action={buildAction('submitAttempt')}
													{@attach enhance(() => {
														return async ({ update }) => {
															await update({ reset: false, navigate: false });
														};
													})}
												>
													<input type="hidden" name="prepItemId" value={item.id} />
													<input
														type="hidden"
														name="prepAssignmentId"
														value={assignRow?.id ?? ''}
													/>
													<input type="hidden" name="revealedAnswer" value="true" />
													<input type="hidden" name="confidence" value="2" />
													<input type="hidden" name="resultStatus" value="needs_review" />
													<input type="hidden" name="markTaskDone" value="false" />
													<Button type="submit" variant="ghost" size="sm">
														<RotateCcw class="size-3.5" />
														<span>Review later</span>
													</Button>
												</form>

												<Button
													type="button"
													variant="ghost"
													size="sm"
													onclick={() => toggleNotePanel(item.stableId)}
												>
													<span>{noteOpen ? 'Hide note' : 'Add note'}</span>
												</Button>
											</div>

											<div class="flex flex-wrap items-center gap-1.5">
												{#if !assignRow && !item.isArchived}
													<form
														method="POST"
														action={buildAction('assignToday')}
														{@attach enhance(() => {
															return async ({ update }) => {
																await update({ reset: false, navigate: false });
															};
														})}
													>
														<input type="hidden" name="stableId" value={item.stableId} />
														<input type="hidden" name="category" value={item.category} />
														<Button type="submit" variant="ghost" size="sm">Use today</Button>
													</form>
												{/if}

												<form
													method="POST"
													action={buildAction('toggleArchive')}
													{@attach enhance(() => {
														return async ({ update }) => {
															await update({ reset: false, navigate: false });
														};
													})}
												>
													<input type="hidden" name="prepItemId" value={item.id} />
													<input
														type="hidden"
														name="archived"
														value={item.isArchived ? 'false' : 'true'}
													/>
													<input type="hidden" name="expectedVersion" value={item.version} />
													<Button
														type="submit"
														variant="ghost"
														size="sm"
														aria-label={item.isArchived ? 'Restore item' : 'Archive item'}
													>
														{#if item.isArchived}
															<ArchiveRestore class="size-3.5" />
														{:else}
															<Archive class="size-3.5" />
														{/if}
													</Button>
												</form>
											</div>
										</div>

										<!-- Optional Lightweight Note Drawer (collapsed by default so zero clutter) -->
										{#if noteOpen}
											<form
												method="POST"
												action={buildAction('submitAttempt')}
												{@attach enhance(() => {
													return async ({ update }) => {
														await update({ reset: false, navigate: false });
														noteOpenIds = { ...noteOpenIds, [item.stableId]: false };
													};
												})}
												class="space-y-2.5 border-t border-[var(--border-hairline)] pt-2.5"
											>
												<input type="hidden" name="prepItemId" value={item.id} />
												<input type="hidden" name="prepAssignmentId" value={assignRow?.id ?? ''} />
												<input type="hidden" name="revealedAnswer" value="true" />
												<input type="hidden" name="confidence" value="4" />
												<input type="hidden" name="resultStatus" value="completed" />
												<input type="hidden" name="markTaskDone" value="true" />

												<Textarea
													id="note-{item.stableId}"
													name="followUpNotes"
													rows={2}
													placeholder="Quick personal reminder or bullet points for next review..."
												/>
												<div class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
													<Select
														id="ev-{item.stableId}"
														name="evidenceId"
														ariaLabel="Optional career evidence"
														options={evidenceOptions}
													/>
													<Button type="submit" variant="secondary" size="sm">
														Save note &amp; mark read
													</Button>
												</div>
											</form>
										{/if}
									</div>
								{/if}
							</div>
						</div>
					</li>
				{/each}
			</ul>

			{#if data.itemsPage.nextCursor}
				<div class="border-t border-[var(--border-hairline)] p-3 text-center">
					<a
						href={buildQuery({ cursor: data.itemsPage.nextCursor, item: null })}
						class="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
					>
						Next page →
					</a>
				</div>
			{/if}
		</section>
	{/if}
</div>

<!-- Add Custom Question & Answer Dialog -->
<Dialog
	bind:open={addItemOpen}
	title="Add Question & Answer"
	description="Add your own interview, English, coding, or custom preparation item anytime."
>
	<form
		method="POST"
		action={buildAction('addItem')}
		{@attach enhance(() => {
			return async ({ update, result }) => {
				await update();
				if (result.type === 'success') {
					addItemOpen = false;
				}
			};
		})}
		class="space-y-3.5"
	>
		<div>
			<label
				for="new-qa-cat"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Category *
			</label>
			<Select
				id="new-qa-cat"
				name="category"
				ariaLabel="Preparation category"
				bind:value={newCategory}
				options={categoryOptions}
			/>
		</div>

		<div>
			<label
				for="new-qa-prompt"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Question / Prompt *
			</label>
			<Textarea
				id="new-qa-prompt"
				name="prompt"
				required
				rows={3}
				placeholder="e.g., How would you design an idempotent webhook processor?"
			/>
		</div>

		<div>
			<label
				for="new-qa-answer"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Answer / Key Notes
			</label>
			<Textarea
				id="new-qa-answer"
				name="suggestedAnswer"
				rows={4}
				placeholder="Concise bullet points or suggested framing to check when reading..."
			/>
		</div>

		<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
			<div>
				<label
					for="new-qa-theme"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Topic
				</label>
				<Input id="new-qa-theme" name="theme" placeholder="e.g., Backend" />
			</div>
			<div>
				<label
					for="new-qa-day"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Day #
				</label>
				<Input
					id="new-qa-day"
					name="dayNumber"
					type="number"
					min="1"
					max="365"
					mono
					defaultValue="1"
				/>
			</div>
			<div>
				<label
					for="new-qa-min"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Minutes
				</label>
				<Input
					id="new-qa-min"
					name="estimatedMinutes"
					type="number"
					min="1"
					max="180"
					mono
					defaultValue="10"
				/>
			</div>
		</div>

		<input type="hidden" name="assignToday" value={newAssignToday ? 'true' : 'false'} />
		<Checkbox
			id="new-qa-today"
			bind:checked={newAssignToday}
			label="Also add to Today's Preparation slot for this category"
		/>

		<div class="flex justify-end gap-2 pt-2">
			<Button type="button" variant="ghost" onclick={() => (addItemOpen = false)}>Cancel</Button>
			<Button type="submit" variant="primary">Save Q&amp;A</Button>
		</div>
	</form>
</Dialog>

<!-- Add Extra Daily Preparation Category Dialog -->
<Dialog
	bind:open={addCategoryOpen}
	title="Add Preparation Category"
	description="Create an extra daily practice category (e.g., System Design, SQL, Architecture)."
	maxWidth="md:max-w-sm"
>
	<form
		method="POST"
		action={buildAction('addCategory')}
		{@attach enhance(() => {
			return async ({ update, result }) => {
				await update();
				if (result.type === 'success') {
					addCategoryOpen = false;
				}
			};
		})}
		class="space-y-3.5"
	>
		<div>
			<label
				for="new-cat-label"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Category name *
			</label>
			<Input id="new-cat-label" name="label" required placeholder="e.g., System Design" />
		</div>

		<div>
			<label
				for="new-cat-min"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Default minutes
			</label>
			<Input
				id="new-cat-min"
				name="defaultMinutes"
				type="number"
				min="1"
				max="180"
				mono
				defaultValue="10"
			/>
		</div>

		<input type="hidden" name="includeInDaily" value={newCatDaily ? 'true' : 'false'} />
		<Checkbox
			id="new-cat-daily"
			bind:checked={newCatDaily}
			label="Include as a daily slot in Today when items exist"
		/>

		<div class="flex justify-end gap-2 pt-2">
			<Button type="button" variant="ghost" onclick={() => (addCategoryOpen = false)}>
				Cancel
			</Button>
			<Button type="submit" variant="primary">Create category</Button>
		</div>
	</form>
</Dialog>
