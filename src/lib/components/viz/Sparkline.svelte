<script lang="ts">
	import { cn } from '#lib/utils/cn';

	export interface SparklinePoint {
		label: string;
		value: number;
		detail?: string;
		isCurrent?: boolean;
	}

	let {
		points,
		height = 68,
		ariaLabel = 'Six-week submission trend',
		class: className = ''
	}: {
		points: readonly SparklinePoint[];
		height?: number;
		ariaLabel?: string;
		class?: string;
	} = $props();

	let activeIndex = $state<number | null>(null);

	let maxVal = $derived(Math.max(1, ...points.map((p) => p.value)));
	let coords = $derived.by(() => {
		const w = 240;
		const h = height;
		const padX = 12;
		const padTop = 10;
		const padBottom = 16;
		const usableW = w - padX * 2;
		const usableH = h - padTop - padBottom;

		return points.map((p, idx) => {
			const x =
				points.length <= 1 ? w / 2 : padX + (idx / Math.max(1, points.length - 1)) * usableW;
			const y = padTop + usableH - (p.value / maxVal) * usableH;
			return { ...p, x, y };
		});
	});

	let linePath = $derived(
		coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
	);

	let areaPath = $derived(
		coords.length > 0
			? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - 16).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - 16).toFixed(1)} Z`
			: ''
	);

	let highlighted = $derived(
		activeIndex !== null ? (coords[activeIndex] ?? null) : (coords[coords.length - 1] ?? null)
	);
</script>

<div class={cn('space-y-2', className)}>
	<div class="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
		<span>
			{#if highlighted}
				{highlighted.detail ?? highlighted.label}:
				<strong class="font-mono text-[var(--text-primary)]">{highlighted.value}</strong>
			{:else}
				Weekly pace
			{/if}
		</span>
		<span class="font-mono tabular-nums">Max {Math.max(0, ...points.map((p) => p.value))}/wk</span>
	</div>

	<svg
		viewBox="0 0 240 {height}"
		role="group"
		aria-label={ariaLabel}
		class="w-full overflow-visible"
	>
		<!-- Zero baseline hairline -->
		<line
			x1="8"
			y1={height - 16}
			x2="232"
			y2={height - 16}
			stroke="var(--chart-grid)"
			stroke-width="1"
		/>

		{#if coords.length > 1}
			<path d={areaPath} fill="var(--accent-soft)" />
			<path
				d={linePath}
				fill="none"
				stroke="var(--chart-cobalt-4)"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		{/if}

		{#each coords as pt, idx (pt.label)}
			<g>
				<circle
					cx={pt.x}
					cy={pt.y}
					r={pt.isCurrent || activeIndex === idx ? 4 : 2.8}
					fill={pt.isCurrent || activeIndex === idx ? 'var(--chart-cobalt-4)' : 'var(--bg-raised)'}
					stroke="var(--chart-cobalt-4)"
					stroke-width="1.8"
				/>
				<circle
					cx={pt.x}
					cy={pt.y}
					r="12"
					fill="transparent"
					tabindex="0"
					role="button"
					aria-label="{pt.detail ?? pt.label}: {pt.value} submitted"
					onmouseenter={() => (activeIndex = idx)}
					onmouseleave={() => (activeIndex = null)}
					onfocus={() => (activeIndex = idx)}
					onblur={() => (activeIndex = null)}
					class="cursor-pointer outline-none"
				/>
				<text
					x={pt.x}
					y={height - 2}
					text-anchor="middle"
					fill={pt.isCurrent ? 'var(--text-primary)' : 'var(--text-muted)'}
					font-size="9.5"
					font-weight={pt.isCurrent ? '600' : '400'}
					font-family="var(--font-mono)"
				>
					{pt.label}
				</text>
			</g>
		{/each}
	</svg>
</div>
