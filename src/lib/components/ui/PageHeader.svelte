<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	let {
		title,
		subtitle = '',
		meta,
		actions,
		class: className = ''
	}: {
		title: string;
		subtitle?: string;
		meta?: Snippet;
		actions?: Snippet;
		class?: string;
	} = $props();
</script>

<header
	class={cn(
		'flex flex-wrap items-end justify-between gap-3 border-b-2 border-[var(--border-strong)] pb-3.5',
		className
	)}
>
	<div class="min-w-0 space-y-0.5">
		{#if meta}
			<div class="mb-1">{@render meta()}</div>
		{/if}
		<h1
			class="font-display text-[27px] leading-tight font-semibold tracking-tight text-[var(--text-primary)]"
		>
			{title}
		</h1>
		{#if subtitle}
			<p class="text-[12.5px] text-[var(--text-secondary)]">
				{subtitle}
			</p>
		{/if}
	</div>

	{#if actions}
		<div class="flex max-w-full min-w-0 flex-wrap items-center gap-2">
			{@render actions()}
		</div>
	{/if}
</header>
