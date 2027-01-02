<script lang="ts">
	import { Check } from '@lucide/svelte';
	import { cn } from '#lib/utils/cn';

	let {
		completed = 0,
		total = 0,
		size = 76,
		ariaLabel,
		class: className = ''
	}: {
		completed: number;
		total: number;
		size?: number;
		ariaLabel?: string;
		class?: string;
	} = $props();

	let radius = 30;
	let circumference = 2 * Math.PI * radius;
	let ratio = $derived(total > 0 ? Math.min(1, Math.max(0, completed / total)) : 0);
	let allDone = $derived(total > 0 && completed >= total);
	let segmentGap = $derived(total > 1 ? 6 : 0);
</script>

<div
	role="img"
	aria-label={ariaLabel ?? `${completed} of ${total} actions completed`}
	class={cn('relative inline-flex shrink-0 items-center justify-center', className)}
	style:width="{size}px"
	style:height="{size}px"
>
	<svg viewBox="0 0 76 76" class="size-full -rotate-90" aria-hidden="true">
		<!-- Base track -->
		<circle cx="38" cy="38" r={radius} fill="none" stroke="var(--chart-track)" stroke-width="5" />

		{#if total > 0 && completed > 0}
			{#if total <= 12}
				{const segLen = $derived(Math.max(2, circumference / total - segmentGap))}
				{#each Array.from({ length: completed }, (_, idx) => idx) as idx (idx)}
					<circle
						cx="38"
						cy="38"
						r={radius}
						fill="none"
						stroke={allDone ? 'var(--chart-positive)' : 'var(--chart-cobalt-4)'}
						stroke-width="5"
						stroke-linecap="round"
						stroke-dasharray="{segLen} {circumference - segLen}"
						stroke-dashoffset={-(idx * (circumference / total))}
						class="transition-[stroke-dashoffset,stroke-dasharray,stroke] duration-200"
					/>
				{/each}
			{:else}
				<circle
					cx="38"
					cy="38"
					r={radius}
					fill="none"
					stroke={allDone ? 'var(--chart-positive)' : 'var(--chart-cobalt-4)'}
					stroke-width="5"
					stroke-linecap="round"
					stroke-dasharray="{ratio * circumference} {circumference}"
					class="transition-[stroke-dashoffset,stroke-dasharray,stroke] duration-200"
				/>
			{/if}
		{/if}
	</svg>

	<div class="absolute inset-0 flex items-center justify-center">
		{#if allDone}
			<Check class="size-5 stroke-[2.25] text-[var(--chart-positive)]" aria-hidden="true" />
		{:else}
			<span class="font-mono text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
				{total > 0 ? `${Math.round(ratio * 100)}%` : '0'}
			</span>
		{/if}
	</div>
</div>
