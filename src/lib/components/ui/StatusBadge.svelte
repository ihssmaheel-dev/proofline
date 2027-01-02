<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	type Tone = 'neutral' | 'brand' | 'positive' | 'warning' | 'critical' | 'info';

	let {
		tone = 'neutral',
		dot = false,
		class: className = '',
		icon,
		children
	}: {
		tone?: Tone;
		dot?: boolean;
		class?: string;
		icon?: Snippet;
		children: Snippet;
	} = $props();

	const toneClasses: Record<Tone, string> = {
		neutral: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]',
		brand: 'bg-[var(--brand-tint)] text-[var(--accent)] border-[var(--brand-tint-border)]',
		positive:
			'bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)] border-[var(--status-positive-border)]',
		warning:
			'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]',
		critical:
			'bg-[var(--status-critical-bg)] text-[var(--status-critical-fg)] border-[var(--status-critical-border)]',
		info: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-border)]'
	};

	const dotClasses: Record<Tone, string> = {
		neutral: 'bg-[var(--text-muted)]',
		brand: 'bg-[var(--accent)]',
		positive: 'bg-[var(--status-positive-fg)]',
		warning: 'bg-[var(--status-warning-fg)]',
		critical: 'bg-[var(--status-critical-fg)]',
		info: 'bg-[var(--accent)]'
	};
</script>

<span
	class={cn(
		'inline-flex items-center gap-1.5 rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] leading-tight font-semibold tracking-[0.08em] whitespace-nowrap uppercase',
		toneClasses[tone],
		className
	)}
>
	{#if dot}
		<span aria-hidden="true" class={cn('size-1.5 shrink-0 rounded-full', dotClasses[tone])}></span>
	{/if}
	{#if icon}
		{@render icon()}
	{/if}
	{@render children()}
</span>
