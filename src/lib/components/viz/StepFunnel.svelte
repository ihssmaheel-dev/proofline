<script lang="ts">
	import { cn } from '#lib/utils/cn';
	import { computeFunnelMetrics, type FunnelStepInput } from './helpers';

	let {
		steps,
		isSnapshot = false,
		class: className = ''
	}: {
		steps: readonly FunnelStepInput[];
		isSnapshot?: boolean;
		class?: string;
	} = $props();

	let computed = $derived(computeFunnelMetrics(steps));

	function bandTone(idx: number, total: number): string {
		if (idx === total - 1) return 'bg-[var(--chart-positive)]';
		if (idx === 0) return 'bg-[var(--chart-cobalt-4)]';
		if (idx === 1) return 'bg-[var(--chart-cobalt-3)]';
		return 'bg-[var(--chart-cobalt-2)]';
	}
</script>

<div class={cn('space-y-4', className)}>
	{#if isSnapshot}
		<p class="text-[12px] text-[var(--text-muted)]">
			Current-record snapshot across submitted applications (historical stage timestamps incomplete
			for older entries).
		</p>
	{/if}

	<div class="space-y-3">
		{#each computed as step, idx (step.stage)}
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
					<div class="flex items-center gap-2">
						<span class="font-medium text-[var(--text-primary)]">{step.stage}</span>
						{#if idx > 0}
							<span class="font-mono text-[11.5px] text-[var(--text-muted)] tabular-nums">
								{step.stepRatioLabel}
							</span>
						{/if}
					</div>
					<div class="flex items-baseline gap-2 tabular-nums">
						<span class="font-mono text-[15px] font-semibold text-[var(--text-primary)]">
							{step.count}
						</span>
						{#if step.pctOfTop !== null && idx > 0}
							<span class="font-mono text-[11.5px] text-[var(--text-secondary)]">
								{step.pctOfTop}%
							</span>
						{/if}
					</div>
				</div>

				<div
					role="img"
					aria-label="{step.stage}: {step.count} ({step.stepRatioLabel})"
					class="h-2.5 w-full overflow-hidden rounded-[4px] bg-[var(--chart-track)]"
				>
					{#if step.widthPct > 0}
						<div
							class={cn(
								'h-full rounded-[4px] transition-all duration-200',
								bandTone(idx, computed.length)
							)}
							style:width="{step.widthPct}%"
						></div>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</div>
