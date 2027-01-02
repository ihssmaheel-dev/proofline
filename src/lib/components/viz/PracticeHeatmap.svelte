<script lang="ts">
	import { cn } from '#lib/utils/cn';
	import { alignHeatmapColumns, type HeatmapDayCell } from './helpers';

	let {
		days,
		totalAttempts = 0,
		class: className = ''
	}: {
		days: readonly HeatmapDayCell[];
		totalAttempts?: number;
		class?: string;
	} = $props();

	let selectedDay = $state<HeatmapDayCell | null>(null);
	let columns = $derived(alignHeatmapColumns(days));
	let activeDay = $derived(selectedDay ?? days[days.length - 1] ?? null);

	function cellTone(count: number): string {
		if (count <= 0) return 'bg-[var(--chart-track)]';
		if (count === 1) return 'bg-[var(--chart-cobalt-1)]';
		if (count === 2) return 'bg-[var(--chart-cobalt-2)]';
		return 'bg-[var(--chart-cobalt-4)]';
	}

	const weekdayLabels = ['Mon', '', 'Wed', '', 'Fri', '', ''];
</script>

{#if totalAttempts === 0}
	<div
		class={cn(
			'flex flex-col items-start justify-between gap-3 rounded-[var(--radius-control)] border border-dashed border-[var(--border-control)] bg-[var(--bg-subtle)]/40 p-4 sm:flex-row sm:items-center',
			className
		)}
	>
		<div class="space-y-0.5">
			<div class="text-[13px] font-medium text-[var(--text-primary)]">
				No logged practice dates yet
			</div>
			<p class="text-[12px] text-[var(--text-secondary)]">
				Check off your first question or coding prompt in Preparation to start your 30-day cadence
				grid.
			</p>
		</div>
		<a
			href="/preparation"
			class="inline-flex h-8 shrink-0 items-center rounded-[var(--radius-control)] bg-[var(--brand)] px-3 text-[12px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)]"
		>
			Start first session
		</a>
	</div>
{:else}
	<div class={cn('space-y-3', className)}>
		<div class="flex flex-wrap items-center justify-between gap-2 text-[12px]">
			<div class="text-[var(--text-secondary)]">
				{#if activeDay}
					<span class="font-mono text-[var(--text-primary)]">{activeDay.date}</span>
					<span class="mx-1.5 text-[var(--text-muted)]">·</span>
					<span class="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
						{activeDay.attemptsCount} attempt{activeDay.attemptsCount === 1 ? '' : 's'}
					</span>
					{#if activeDay.uniqueItemsCount > 0}
						<span class="text-[var(--text-muted)]">
							({activeDay.uniqueItemsCount} unique item{activeDay.uniqueItemsCount === 1
								? ''
								: 's'})
						</span>
					{/if}
				{/if}
			</div>

			<div class="flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
				<span>Less</span>
				<span class="size-2.5 rounded-[2px] bg-[var(--chart-track)]" aria-hidden="true"></span>
				<span class="size-2.5 rounded-[2px] bg-[var(--chart-cobalt-1)]" aria-hidden="true"></span>
				<span class="size-2.5 rounded-[2px] bg-[var(--chart-cobalt-2)]" aria-hidden="true"></span>
				<span class="size-2.5 rounded-[2px] bg-[var(--chart-cobalt-4)]" aria-hidden="true"></span>
				<span>More</span>
			</div>
		</div>

		<div class="flex items-start gap-2 overflow-x-auto pb-1">
			<!-- Weekday labels -->
			<div
				aria-hidden="true"
				class="grid shrink-0 grid-rows-7 gap-1.5 pt-0.5 text-[10px] leading-none text-[var(--text-muted)]"
			>
				{#each weekdayLabels as lbl, rIdx (rIdx)}
					<span class="flex h-4 items-center font-mono">{lbl}</span>
				{/each}
			</div>

			<!-- 5-week columns -->
			<div class="flex gap-1.5">
				{#each columns as weekCol, cIdx (cIdx)}
					<div class="grid grid-rows-7 gap-1.5">
						{#each weekCol as cell, rIdx (`${cIdx}-${rIdx}`)}
							{#if cell}
								<button
									type="button"
									onmouseenter={() => (selectedDay = cell)}
									onmouseleave={() => (selectedDay = null)}
									onfocus={() => (selectedDay = cell)}
									onblur={() => (selectedDay = null)}
									aria-label="{cell.date}: {cell.attemptsCount} practice attempt{cell.attemptsCount ===
									1
										? ''
										: 's'}"
									class={cn(
										'size-4 rounded-[3px] transition-transform duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
										cellTone(cell.attemptsCount),
										cell.isToday &&
											'ring-1 ring-[var(--text-primary)] ring-offset-1 ring-offset-[var(--bg-raised)]',
										selectedDay?.date === cell.date && 'scale-110'
									)}
								></button>
							{:else}
								<span class="size-4" aria-hidden="true"></span>
							{/if}
						{/each}
					</div>
				{/each}
			</div>
		</div>
	</div>
{/if}
