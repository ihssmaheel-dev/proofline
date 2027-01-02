<script lang="ts">
	import { cn } from '#lib/utils/cn';

	export interface DonutSlice {
		key: string;
		label: string;
		value: number;
		color: string;
	}

	let {
		slices,
		total,
		centerLabel = 'active',
		size = 128,
		class: className = ''
	}: {
		slices: readonly DonutSlice[];
		total: number;
		centerLabel?: string;
		size?: number;
		class?: string;
	} = $props();

	let activeKey = $state<string | null>(null);

	const radius = 44;
	const circumference = 2 * Math.PI * radius;

	let arcs = $derived.by(() => {
		const nonZero = slices.filter((s) => s.value > 0);
		if (total <= 0 || nonZero.length === 0) return [];
		let acc = 0;
		const gap = nonZero.length > 1 ? 2.5 : 0;
		return nonZero.map((slice) => {
			const rawLen = (slice.value / total) * circumference;
			const length = Math.max(2, rawLen - gap);
			const offset = -(acc / total) * circumference;
			acc += slice.value;
			return {
				...slice,
				pct: Math.round((slice.value / total) * 100),
				dasharray: `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`,
				dashoffset: offset.toFixed(2)
			};
		});
	});
</script>

<div class={cn('flex flex-col items-start gap-5 sm:flex-row sm:items-center', className)}>
	<div
		role="img"
		aria-label="Sponsorship breakdown across {total} {centerLabel} roles"
		class="relative shrink-0"
		style:width="{size}px"
		style:height="{size}px"
	>
		<svg viewBox="0 0 112 112" class="size-full -rotate-90" aria-hidden="true">
			<circle
				cx="56"
				cy="56"
				r={radius}
				fill="none"
				stroke="var(--chart-track)"
				stroke-width="11"
			/>
			{#each arcs as arc (arc.key)}
				<circle
					cx="56"
					cy="56"
					r={radius}
					fill="none"
					stroke={arc.color}
					stroke-width={activeKey === arc.key ? '13' : '11'}
					stroke-dasharray={arc.dasharray}
					stroke-dashoffset={arc.dashoffset}
					class={cn(
						'transition-all duration-150',
						activeKey !== null && activeKey !== arc.key && 'opacity-40'
					)}
				/>
			{/each}
		</svg>
		<div class="absolute inset-0 flex flex-col items-center justify-center text-center">
			<span
				class="font-mono text-[20px] leading-none font-semibold text-[var(--text-primary)] tabular-nums"
			>
				{total}
			</span>
			<span class="mt-0.5 text-[10.5px] text-[var(--text-muted)]">{centerLabel}</span>
		</div>
	</div>

	<ul class="min-w-0 flex-1 space-y-1.5 text-[12.5px]">
		{#each slices as slice (slice.key)}
			{const pct = $derived(total > 0 ? Math.round((slice.value / total) * 100) : 0)}
			<li>
				<button
					type="button"
					onmouseenter={() => (activeKey = slice.key)}
					onmouseleave={() => (activeKey = null)}
					onfocus={() => (activeKey = slice.key)}
					onblur={() => (activeKey = null)}
					class={cn(
						'flex w-full items-center justify-between gap-3 rounded-[6px] px-2 py-1 text-left transition-colors',
						activeKey === slice.key && 'bg-[var(--bg-hover)]'
					)}
				>
					<span class="flex min-w-0 items-center gap-2">
						<span
							class="size-2.5 shrink-0 rounded-[2px]"
							style:background-color={slice.color}
							aria-hidden="true"
						></span>
						<span class="truncate text-[var(--text-secondary)]">{slice.label}</span>
					</span>
					<span class="shrink-0 font-mono font-medium text-[var(--text-primary)] tabular-nums">
						{slice.value}
						<span class="ml-1 text-[11px] text-[var(--text-muted)]">({pct}%)</span>
					</span>
				</button>
			</li>
		{/each}
	</ul>
</div>
