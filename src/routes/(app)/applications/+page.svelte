<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { DropdownMenu } from 'bits-ui';
	import {
		ArrowRightLeft,
		CalendarClock,
		ChevronLeft,
		ChevronRight,
		Columns3,
		ExternalLink,
		List,
		MoreHorizontal,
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
		PageHeader,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { applicationTone, stageLabel } from '#lib/components/domain/status-meta';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let recordModalOpen = $state(false);
	let qInput = $derived(data.filters.q);
	let dragAppId = $state<string | null>(null);
	let dragOverColumn = $state<string | null>(null);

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
		{ id: 'applied', label: 'Applied', dot: 'bg-[var(--accent)]' },
		{ id: 'screening', label: 'Screening', dot: 'bg-[var(--accent)]' },
		{ id: 'assessment', label: 'Assessment', dot: 'bg-[var(--status-warning-fg)]' },
		{ id: 'interview', label: 'Interview', dot: 'bg-[var(--accent)]' },
		{ id: 'offer', label: 'Offer', dot: 'bg-[var(--status-positive-fg)]' }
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

	const boardMoveOptions = [
		{ value: 'applied', label: 'Applied' },
		{ value: 'screening', label: 'Screening' },
		{ value: 'assessment', label: 'Assessment' },
		{ value: 'interview', label: 'Interview' },
		{ value: 'offer', label: 'Offer' },
		{ value: 'accepted', label: 'Accepted' },
		{ value: 'rejected', label: 'Rejected' },
		{ value: 'withdrawn', label: 'Withdrawn' }
	] as const;

	function buildQueryUrl(overrides: Record<string, string | number | null>) {
		const sp = new URLSearchParams();
		const status = overrides.status !== undefined ? overrides.status : data.filters.status;
		const view = overrides.view !== undefined ? overrides.view : data.filters.view;
		const q = overrides.q !== undefined ? overrides.q : qInput;
		const pageNum = overrides.page !== undefined ? overrides.page : 1;
		const month = overrides.month !== undefined ? overrides.month : data.activeMonth;

		if (status && status !== 'all') sp.set('status', String(status));
		if (view && view !== 'table') sp.set('view', String(view));
		if (q && String(q).trim()) sp.set('q', String(q).trim());
		if (Number(pageNum) > 1) sp.set('page', String(pageNum));
		if (view === 'calendar' && month) sp.set('month', String(month));

		const qs = sp.toString();
		return `/applications${qs ? `?${qs}` : ''}`;
	}

	function submitSearch(e: SubmitEvent) {
		e.preventDefault();
		void goto(buildQueryUrl({ page: 1 }));
	}

	function submitBoardMove(appId: string, targetStatus: string) {
		const formEl = document.getElementById(`move-form-${appId}`) as HTMLFormElement | null;
		const input = document.getElementById(`move-status-${appId}`) as HTMLInputElement | null;
		if (formEl && input) {
			input.value = targetStatus;
			formEl.requestSubmit();
		}
	}

	function dropOnColumn(targetStatus: string) {
		dragOverColumn = null;
		if (!dragAppId) return;
		const item = data.listing.items.find((a) => a.id === dragAppId);
		dragAppId = null;
		if (!item || item.status === targetStatus) return;
		submitBoardMove(item.id, targetStatus);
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

	function formatTimeOnly(isoUtc: string) {
		try {
			return new Intl.DateTimeFormat('en-GB', {
				timeZone: data.timezone,
				hour: '2-digit',
				minute: '2-digit',
				hour12: false
			}).format(new Date(isoUtc));
		} catch {
			return '';
		}
	}

	function utcToLocalDate(isoUtc: string): string {
		try {
			const parts = new Intl.DateTimeFormat('en-CA', {
				timeZone: data.timezone,
				year: 'numeric',
				month: '2-digit',
				day: '2-digit'
			}).formatToParts(new Date(isoUtc));
			const y = parts.find((p) => p.type === 'year')?.value ?? '';
			const m = parts.find((p) => p.type === 'month')?.value ?? '';
			const d = parts.find((p) => p.type === 'day')?.value ?? '';
			return y && m && d ? `${y}-${m}-${d}` : isoUtc.slice(0, 10);
		} catch {
			return isoUtc.slice(0, 10);
		}
	}

	// Real Monthly Calendar Grid Builder
	interface CalendarDayEvent {
		id: string;
		kind: 'interview' | 'task' | 'applied';
		title: string;
		subtitle: string;
		timeLabel?: string;
		href: string;
		badge?: string;
	}

	let selectedDayIso = $derived(data.todayIso);

	function shiftMonth(monthStr: string, delta: number): string {
		const [y, m] = monthStr.split('-').map(Number);
		const d = new Date(Date.UTC(y, m - 1 + delta, 1));
		return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
	}

	let monthHeading = $derived.by(() => {
		const [y, m] = data.activeMonth.split('-').map(Number);
		return new Intl.DateTimeFormat('en-US', {
			timeZone: 'UTC',
			month: 'long',
			year: 'numeric'
		}).format(new Date(Date.UTC(y, m - 1, 15)));
	});

	let eventsByDate = $derived.by(() => {
		const map: Record<string, CalendarDayEvent[]> = {};
		const pushEvent = (dateStr: string, ev: CalendarDayEvent) => {
			if (!dateStr) return;
			const list = map[dateStr] ?? [];
			list.push(ev);
			map[dateStr] = list;
		};

		if (data.calendar) {
			for (const iv of data.calendar.interviews) {
				const dStr = utcToLocalDate(iv.scheduledAtUtc);
				pushEvent(dStr, {
					id: `iv-${iv.id}`,
					kind: 'interview',
					title: `${iv.companyName} · ${iv.roundLabel}`,
					subtitle: `${iv.roleTitle} · ${formatLocalInterview(iv.scheduledAtUtc)}`,
					timeLabel: formatTimeOnly(iv.scheduledAtUtc),
					href: `/applications/${iv.applicationId}`,
					badge: stageLabel(iv.status)
				});
			}
			for (const t of data.calendar.tasks) {
				if (!t.dueDate) continue;
				pushEvent(t.dueDate, {
					id: `task-${t.id}`,
					kind: 'task',
					title: t.title,
					subtitle: t.reason,
					href:
						t.linkedEntityType === 'application' && t.linkedEntityId
							? `/applications/${t.linkedEntityId}`
							: '/today',
					badge: 'Due'
				});
			}
			for (const app of data.calendar.appliedEntries ?? []) {
				if (!app.appliedDate) continue;
				pushEvent(app.appliedDate, {
					id: `app-${app.id}`,
					kind: 'applied',
					title: `Applied: ${app.companyName}`,
					subtitle: app.roleTitle,
					href: `/applications/${app.id}`,
					badge: stageLabel(app.status)
				});
			}
		}

		return map;
	});

	let monthCells = $derived.by(() => {
		const [y, m] = data.activeMonth.split('-').map(Number);
		const firstOfMonth = new Date(Date.UTC(y, m - 1, 1));
		const firstDowMonFirst = (firstOfMonth.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
		const gridStart = new Date(Date.UTC(y, m - 1, 1 - firstDowMonFirst));
		const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
		const totalSlots = Math.ceil((firstDowMonFirst + daysInMonth) / 7) * 7;

		return Array.from({ length: totalSlots }, (_, idx) => {
			const cellDate = new Date(
				Date.UTC(gridStart.getUTCFullYear(), gridStart.getUTCMonth(), gridStart.getUTCDate() + idx)
			);
			const iso = `${cellDate.getUTCFullYear()}-${String(cellDate.getUTCMonth() + 1).padStart(2, '0')}-${String(cellDate.getUTCDate()).padStart(2, '0')}`;
			return {
				iso,
				dayNumber: cellDate.getUTCDate(),
				inCurrentMonth: cellDate.getUTCMonth() === m - 1,
				isToday: iso === data.todayIso,
				events: eventsByDate[iso] ?? []
			};
		});
	});

	let selectedDayEvents = $derived(eventsByDate[selectedDayIso] ?? []);
</script>

<svelte:head>
	<title>Applications — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<PageHeader
		title="Applications"
		subtitle="Submission history, Kanban pipeline stages, interview dates, and follow-up schedule."
	>
		{#snippet actions()}
			<div
				role="group"
				aria-label="Applications view switcher"
				class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
			>
				<a
					href={buildQueryUrl({ view: 'table', page: 1 })}
					aria-current={data.filters.view === 'table' ? 'page' : undefined}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium',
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
					aria-current={data.filters.view === 'board' ? 'page' : undefined}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium',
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
					aria-current={data.filters.view === 'calendar' ? 'page' : undefined}
					class={[
						'inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12px] font-medium',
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

	<!-- Compact 3-Cell Pipeline Strip -->
	<div
		class="grid grid-cols-3 overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="px-3.5 py-3 md:px-4">
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Active Pipeline</div>
			<div
				class="mt-0.5 font-mono text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]"
			>
				{counts.active ?? 0}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				{counts.interview ?? 0} in interview stage
			</div>
		</div>

		<div class="relative px-3.5 py-3 md:px-4">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Total Submitted</div>
			<div
				class="mt-0.5 font-mono text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]"
			>
				{submittedTotal}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				Excludes saved drafts
			</div>
		</div>

		<div class="relative px-3.5 py-3 md:px-4">
			<div
				aria-hidden="true"
				class="absolute top-3 bottom-3 left-0 w-px bg-[var(--border-hairline)]"
			></div>
			<div class="text-[11px] font-medium text-[var(--text-muted)]">Saved Drafts</div>
			<div
				class="mt-0.5 font-mono text-[18px] font-semibold tracking-tight tabular-nums md:text-[21px]"
			>
				{counts.saved ?? 0}
			</div>
			<div class="hidden text-[11.5px] text-[var(--text-secondary)] tabular-nums md:block">
				Pre-submission only
			</div>
		</div>
	</div>

	<!-- Underline Stage Filter Tabs (for List & Board) -->
	{#if data.filters.view !== 'calendar'}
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
					class="inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
				>
					<X class="size-3.5" />
					<span>Clear</span>
				</a>
			{/if}
		</form>
	{/if}

	<!-- VIEW 1: PROPER MONTHLY CALENDAR GRID + DAY AGENDA -->
	{#if data.filters.view === 'calendar' && data.calendar}
		<div class="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
			<section
				aria-label="Monthly application and interview calendar"
				class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div class="flex items-center gap-2">
						<a
							href={buildQueryUrl({ view: 'calendar', month: shiftMonth(data.activeMonth, -1) })}
							aria-label="Previous month"
							class="inline-flex size-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
						>
							<ChevronLeft class="size-4" />
						</a>
						<h2
							class="min-w-[140px] text-center text-[15px] font-semibold text-[var(--text-primary)]"
						>
							{monthHeading}
						</h2>
						<a
							href={buildQueryUrl({ view: 'calendar', month: shiftMonth(data.activeMonth, 1) })}
							aria-label="Next month"
							class="inline-flex size-8 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
						>
							<ChevronRight class="size-4" />
						</a>
						<a
							href={buildQueryUrl({ view: 'calendar', month: data.todayIso.slice(0, 7) })}
							class="ml-1 inline-flex h-8 items-center rounded-[var(--radius-control)] border border-[var(--border-control)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
						>
							Today
						</a>
					</div>

					<div class="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
						<span class="inline-flex items-center gap-1.5">
							<span class="size-2 rounded-full bg-[var(--accent)]"></span>
							<span>Interview</span>
						</span>
						<span class="inline-flex items-center gap-1.5">
							<span class="size-2 rounded-full bg-[var(--status-warning-fg)]"></span>
							<span>Follow-up</span>
						</span>
						<span class="inline-flex items-center gap-1.5">
							<span class="size-2 rounded-full bg-[var(--status-positive-fg)]"></span>
							<span>Submitted</span>
						</span>
					</div>
				</div>

				<!-- 7-Column Weekday Header -->
				<div
					class="grid grid-cols-7 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-center text-[11.5px] font-medium text-[var(--text-muted)]"
				>
					{#each ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as dayName (dayName)}
						<div class="py-2">{dayName}</div>
					{/each}
				</div>

				<!-- Calendar Day Grid -->
				<div class="grid grid-cols-7 divide-x divide-y divide-[var(--border-hairline)]">
					{#each monthCells as cell (cell.iso)}
						{const isSelected = $derived(selectedDayIso === cell.iso)}
						<div
							class={[
								'min-h-[84px] p-1.5 transition-colors md:min-h-[112px] md:p-2',
								!cell.inCurrentMonth && 'bg-[var(--bg-subtle)]/40 opacity-55',
								isSelected && 'bg-[var(--accent-soft)]/50'
							]}
						>
							<div class="flex items-center justify-between gap-1">
								<button
									type="button"
									onclick={() => (selectedDayIso = cell.iso)}
									class={[
										'inline-flex size-6 items-center justify-center rounded-full font-mono text-[11.5px] font-medium tabular-nums transition-colors',
										cell.isToday
											? 'bg-[var(--brand)] font-semibold text-[var(--brand-fg)]'
											: isSelected
												? 'bg-[var(--accent)] text-white'
												: 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
									]}
								>
									{cell.dayNumber}
								</button>
								{#if cell.events.length > 0}
									<span class="font-mono text-[10px] text-[var(--text-muted)] md:hidden">
										{cell.events.length}
									</span>
								{/if}
							</div>

							<!-- Compact Event Chips inside cell -->
							<div class="mt-1 space-y-1">
								{#each cell.events.slice(0, 3) as ev (ev.id)}
									<a
										href={ev.href}
										title="{ev.title} — {ev.subtitle}"
										class={[
											'hidden truncate rounded px-1.5 py-0.5 text-[10.5px] font-medium md:block',
											ev.kind === 'interview'
												? 'bg-[var(--accent-soft)] text-[var(--accent)]'
												: ev.kind === 'task'
													? 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
													: 'bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)]'
										]}
									>
										{ev.timeLabel ? `${ev.timeLabel} ${ev.title}` : ev.title}
									</a>
								{/each}
								{#if cell.events.length > 3}
									<button
										type="button"
										onclick={() => (selectedDayIso = cell.iso)}
										class="hidden px-1 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] md:block"
									>
										+{cell.events.length - 3} more
									</button>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			</section>

			<!-- Day Detail Sidebar & Upcoming Schedule -->
			<aside class="space-y-4">
				<section
					class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
				>
					<div class="border-b border-[var(--border-hairline)] px-4 py-3">
						<div class="text-[12px] font-medium text-[var(--accent)] tabular-nums">
							{selectedDayIso} ({data.timezone})
						</div>
						<h3 class="mt-0.5 text-[14px] font-semibold text-[var(--text-primary)]">
							Selected Day Agenda
						</h3>
					</div>

					{#if selectedDayEvents.length === 0}
						<p class="p-4 text-[12.5px] text-[var(--text-muted)]">
							No interviews, submissions, or reminders on {selectedDayIso}. Click any marked date in
							the grid to inspect.
						</p>
					{:else}
						<ul class="divide-y divide-[var(--border-hairline)]">
							{#each selectedDayEvents as ev (ev.id)}
								<li class="px-4 py-3 hover:bg-[var(--bg-hover)]">
									<div class="flex items-start justify-between gap-2">
										<a
											href={ev.href}
											class="text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
										>
											{ev.title}
										</a>
										{#if ev.badge}
											<StatusBadge
												tone={
													ev.kind === 'interview'
														? 'brand'
														: ev.kind === 'task'
															? 'warning'
															: 'positive'
												}
											>
												{ev.badge}
											</StatusBadge>
										{/if}
									</div>
									<p class="mt-0.5 text-[12px] text-[var(--text-secondary)]">{ev.subtitle}</p>
								</li>
							{/each}
						</ul>
					{/if}
				</section>

				<section
					class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
				>
					<div class="border-b border-[var(--border-hairline)] px-4 py-3">
						<h3 class="text-[13.5px] font-semibold text-[var(--text-primary)]">
							Upcoming Interviews ({data.calendar.interviews.length})
						</h3>
					</div>
					{#if data.calendar.interviews.length === 0}
						<p class="p-4 text-[12.5px] text-[var(--text-muted)]">No interviews scheduled yet.</p>
					{:else}
						<ul class="divide-y divide-[var(--border-hairline)]">
							{#each data.calendar.interviews.slice(0, 6) as iv (iv.id)}
								<li class="px-4 py-2.5 text-[12.5px]">
									<a
										href="/applications/{iv.applicationId}"
										class="font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
									>
										{iv.companyName} · {iv.roundLabel}
									</a>
									<div class="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
										{formatLocalInterview(iv.scheduledAtUtc)}
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				</section>
			</aside>
		</div>

		<!-- VIEW 2: PROPER HORIZONTAL KANBAN BOARD -->
	{:else if data.filters.view === 'board'}
		<div class="flex gap-3 overflow-x-auto pb-3 lg:grid lg:grid-cols-5 lg:overflow-visible">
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
						'flex min-h-[380px] w-[265px] shrink-0 flex-col rounded-[var(--radius-surface)] border transition-colors lg:w-auto lg:min-w-0',
						dragOverColumn === col.id
							? 'border-[var(--accent)] bg-[var(--accent-soft)]'
							: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75'
					]}
				>
					<!-- Sticky Kanban Lane Header -->
					<div
						class="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-2.5"
					>
						<div class="flex items-center gap-2">
							<span class="size-2 rounded-full {col.dot}" aria-hidden="true"></span>
							<span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
								{col.label}
							</span>
						</div>
						<span
							class="rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums"
						>
							{colItems.length}
						</span>
					</div>

					<!-- Scrollable Lane Cards -->
					<div
						class="flex max-h-[calc(100dvh-320px)] flex-1 flex-col gap-2.5 overflow-y-auto p-2.5"
					>
						{#if colItems.length === 0}
							<div
								class="flex min-h-[112px] items-center justify-center rounded-[var(--radius-control)] border border-dashed border-[var(--border-hairline)] p-4 text-center text-[11.5px] text-[var(--text-muted)]"
							>
								Drop here for {col.label}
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
									class="group cursor-grab rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3 shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)] active:cursor-grabbing"
								>
									<div class="flex items-start justify-between gap-2">
										<a
											href={`/applications/${app.id}`}
											class="min-w-0 truncate text-[13px] font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
										>
											{app.companyNameSnapshot}
										</a>

										<!-- Sleek stage switcher menu (zero cluttered inline select bars) -->
										<DropdownMenu.Root>
											<DropdownMenu.Trigger
												aria-label="Move {app.companyNameSnapshot} to another stage"
												class="inline-flex size-6 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-muted)] opacity-80 transition-opacity group-hover:opacity-100 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
											>
												<MoreHorizontal class="size-3.5" />
											</DropdownMenu.Trigger>
											<DropdownMenu.Portal>
												<DropdownMenu.Content
													align="end"
													sideOffset={4}
													class="z-50 min-w-[168px] rounded-[var(--radius-panel)] border border-[var(--border-control)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-md)]"
												>
													<div class="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
														Move stage to
													</div>
													{#each boardMoveOptions as opt (opt.value)}
														{#if opt.value !== app.status}
															<DropdownMenu.Item
																onSelect={() => submitBoardMove(app.id, opt.value)}
																class="flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 text-[12px] text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
															>
																<ArrowRightLeft class="size-3 text-[var(--text-muted)]" />
																<span>{opt.label}</span>
															</DropdownMenu.Item>
														{/if}
													{/each}
												</DropdownMenu.Content>
											</DropdownMenu.Portal>
										</DropdownMenu.Root>
									</div>

									<p
										class="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-[var(--text-secondary)]"
									>
										{app.roleTitleSnapshot}
									</p>

									<div
										class="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-[11.5px] text-[var(--text-muted)] tabular-nums"
									>
										<span>{app.countrySnapshot ?? 'INTL'} · {app.workMode}</span>
										<span>{app.appliedDate ?? 'Draft'}</span>
									</div>

									{#if app.nextTask}
										<div class="mt-1.5 truncate text-[11px] text-[var(--accent)]">
											Next: {app.nextTask.dueDate ?? 'Open reminder'}
										</div>
									{/if}

									<!-- Hidden form for drag-and-drop & menu submit -->
									<form
										id="move-form-{app.id}"
										method="POST"
										action="?/moveStage"
										{@attach enhance()}
										class="hidden"
									>
										<input type="hidden" name="applicationId" value={app.id} />
										<input type="hidden" name="version" value={app.version} />
										<input
											id="move-status-{app.id}"
											type="hidden"
											name="status"
											value={app.status}
										/>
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
								{#if safeExternalHref(app.applicationUrl)}
									<a
										href={safeExternalHref(app.applicationUrl) ?? undefined}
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
