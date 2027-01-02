<script lang="ts">
	import { cn } from '#lib/utils/cn';

	export interface MeterSegment {
		label: string;
		value: number;
		tone?: 'cobalt' | 'positive' | 'subtle' | 'muted';
	}

	let {
		mode = 'target',
		value = 0,
		target = 10,
		maxDiscrete = 12,
		segments = [],
		ariaLabel = 'Progress meter',
		class: className = ''
	}: {
		mode?: 'target' | 'composition';
		value?: number;
		target?: number;
		maxDiscrete?: number;
		segments?: readonly MeterSegment[];
		ariaLabel?: string;
		class?: string;
	} = $props();

	let safeTarget = $derived(Math.max(1, target));
	let discreteCount = $derived(Math.min(maxDiscrete, safeTarget));
	let filledCells = $derived(
		safeTarget <= maxDiscrete
			? Math.min(discreteCount, Math.max(0, value))
			: Math.min(discreteCount, Math.round((Math.max(0, value) / safeTarget) * discreteCount))
	);

	let totalComp = $derived(
		Math.max(
			1,
			segments.reduce((s, seg) => s + Math.max(0, seg.value), 0)
		)
	);

	function toneFill(tone?: MeterSegment['tone']): string {
		if (tone === 'positive') return 'bg-[var(--chart-positive)]';
		if (tone === 'cobalt') return 'bg-[var(--chart-cobalt-4)]';
		if (tone === 'muted') return 'bg-[var(--chart-cobalt-2)]';
		return 'bg-[var(--chart-track)]';
	}
</script>

{#if mode === 'target'}
	<div
		role="img"
		aria-label={ariaLabel}
		class={cn('grid gap-1', className)}
		style:grid-template-columns="repeat({discreteCount}, minmax(0, 1fr))"
	>
		{#each Array.from({ length: discreteCount }, (_, idx) => idx) as idx (idx)}
			<span
				class={cn(
					'h-2 rounded-[2px] transition-colors duration-200',
					idx < filledCells
						? value >= safeTarget
							? 'bg-[var(--chart-positive)]'
							: 'bg-[var(--chart-cobalt-4)]'
						: 'bg-[var(--chart-track)]'
				)}
			></span>
		{/each}
	</div>
{:else}
	<div class={cn('space-y-2', className)}>
		<div
			role="img"
			aria-label={ariaLabel}
			class="flex h-2.5 w-full overflow-hidden rounded-[4px] bg-[var(--chart-track)]"
		>
			{#each segments as seg (seg.label)}
				{#if seg.value > 0}
					<div
						class={cn(
							'h-full border-r border-[var(--bg-raised)] transition-[width,background-color] duration-200 last:border-r-0',
							toneFill(seg.tone)
						)}
						style:width="{(seg.value / totalComp) * 100}%"
						title="{seg.label}: {seg.value}"
					></div>
				{/if}
			{/each}
		</div>
		<div
			class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[var(--text-secondary)]"
		>
			{#each segments.filter((s) => s.value > 0) as seg (seg.label)}
				<span class="inline-flex items-center gap-1.5 tabular-nums">
					<span class={cn('size-2 rounded-[2px]', toneFill(seg.tone))} aria-hidden="true"></span>
					<span>{seg.label}:</span>
					<span class="font-medium text-[var(--text-primary)]">{seg.value} min</span>
				</span>
			{:else}
				<span class="text-[var(--text-muted)]">No estimated minutes queued yet</span>
			{/each}
		</div>
	</div>
{/if}
