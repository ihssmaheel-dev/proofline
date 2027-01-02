<script lang="ts">
	import { cn } from '#lib/utils/cn';
	import { computeDotMatrixColumns, type DotMatrixWeek } from './helpers';

	let {
		weeks,
		ariaLabel = 'Weekly application submissions dot-matrix column chart',
		class: className = ''
	}: {
		weeks: readonly DotMatrixWeek[];
		ariaLabel?: string;
		class?: string;
	} = $props();

	let activeIndex = $state<number | null>(null);

	let computed = $derived(computeDotMatrixColumns(weeks, 10));
	let columns = $derived(computed.columns);
	let blocksPerCol = $derived(computed.blocksPerColumn);

	let activeCol = $derived(
		activeIndex !== null ? (columns[activeIndex] ?? null) : (columns[columns.length - 1] ?? null)
	);
</script>

<div class={cn('space-y-3', className)} role="group" aria-label={ariaLabel}>
	<!-- Live accessible readout bar -->
	<div
		class="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]"
	>
		<div>
			{#if activeCol}
				<span class="font-mono text-[var(--text-primary)]">{activeCol.weekStart}</span>
				<span class="text-[var(--text-muted)]">.. {activeCol.weekEnd.slice(5)}</span>
				<span class="mx-1.5 text-[var(--text-muted)]">·</span>
				<span class="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
					{activeCol.count} submitted
				</span>
				{#if activeCol.isPartialWeek}
					<span class="ml-1.5 text-[11px] text-[var(--text-muted)]">(partial week)</span>
				{/if}
			{/if}
		</div>
		<div class="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
			<span class="inline-flex items-center gap-1.5">
				<span class="size-2 rounded-[2px] bg-[var(--chart-cobalt-4)]" aria-hidden="true"></span>
				<span>Current week</span>
			</span>
			<span class="inline-flex items-center gap-1.5">
				<span class="size-2 rounded-[2px] bg-[var(--chart-cobalt-2)]" aria-hidden="true"></span>
				<span>Prior weeks</span>
			</span>
		</div>
	</div>

	<!-- Segmented Dot-Matrix Grid -->
	<div class="relative pt-2">
		<!-- Subtle horizontal baseline gridlines -->
		<div
			aria-hidden="true"
			class="pointer-events-none absolute inset-x-0 top-2 bottom-7 flex flex-col justify-between"
		>
			<div class="border-t border-dashed border-[var(--chart-grid)]"></div>
			<div class="border-t border-dashed border-[var(--chart-grid)]"></div>
			<div class="border-t border-[var(--border-hairline)]"></div>
		</div>

		<div
			class="relative grid items-end gap-1.5 sm:gap-2"
			style:grid-template-columns="repeat({Math.max(1, columns.length)}, minmax(0, 1fr))"
		>
			{#each columns as col, idx (col.weekStart)}
				{const isSelected = $derived(activeIndex === idx)}
				<button
					type="button"
					onmouseenter={() => (activeIndex = idx)}
					onmouseleave={() => (activeIndex = null)}
					onfocus={() => (activeIndex = idx)}
					onblur={() => (activeIndex = null)}
					class={cn(
						'group flex flex-col items-center gap-1.5 rounded-[6px] py-0.5 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
						isSelected && 'bg-[var(--bg-hover)]'
					)}
				>
					<!-- Value label -->
					<span
						class={cn(
							'font-mono text-[11px] tabular-nums transition-colors',
							col.count > 0
								? col.isCurrentWeek
									? 'font-semibold text-[var(--accent)]'
									: 'font-medium text-[var(--text-primary)]'
								: 'text-[var(--text-muted)]'
						)}
					>
						{col.count}<span class="sr-only">
							submitted for week {col.weekStart}{col.isPartialWeek ? ' (partial week)' : ''},
						</span>
					</span>

					<!-- Vertical stack of discrete rounded blocks (zero = empty hairline slot) -->
					<div
						class="flex h-32 w-full max-w-[30px] flex-col-reverse justify-start gap-[3px] px-0.5"
					>
						{#if col.blocksFilled === 0}
							<span
								aria-hidden="true"
								class="h-[3px] w-full rounded-[1px] bg-[var(--chart-track)]"
							></span>
						{:else}
							{#each Array.from({ length: col.blocksFilled }, (_, bIdx) => bIdx) as bIdx (bIdx)}
								<span
									aria-hidden="true"
									style:height="calc((100% - {(blocksPerCol - 1) * 3}px) / {blocksPerCol})"
									class={cn(
										'w-full rounded-[3px] transition-opacity duration-150',
										col.isCurrentWeek
											? 'bg-[var(--chart-cobalt-4)]'
											: bIdx >= col.blocksFilled - 1
												? 'bg-[var(--chart-cobalt-3)]'
												: 'bg-[var(--chart-cobalt-2)]',
										col.isPartialWeek && 'ring-1 ring-[var(--accent-border)] ring-inset',
										activeIndex !== null && !isSelected && 'opacity-55'
									)}
								></span>
							{/each}
						{/if}
					</div>

					<!-- ISO Week label -->
					<span
						class={cn(
							'font-mono text-[10px] tabular-nums',
							col.isCurrentWeek
								? 'font-semibold text-[var(--text-primary)]'
								: 'text-[var(--text-muted)]'
						)}
					>
						{col.label}{#if col.isPartialWeek}*{/if}
					</span>
				</button>
			{/each}
		</div>
	</div>
</div>
