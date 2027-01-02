<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	let {
		title,
		subtitle,
		asOf,
		badge,
		actions,
		showTable = $bindable(false),
		hasTableToggle = false,
		table,
		footnote,
		class: className = '',
		children
	}: {
		title: string;
		subtitle?: string;
		asOf?: string;
		badge?: Snippet;
		actions?: Snippet;
		showTable?: boolean;
		hasTableToggle?: boolean;
		table?: Snippet;
		footnote?: string;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<section
	class={cn(
		'flex flex-col rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5 md:p-6',
		className
	)}
>
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0 space-y-1">
			<div class="flex flex-wrap items-center gap-2">
				<h2
					class="text-[17px] leading-snug font-semibold tracking-tight text-[var(--text-primary)]"
				>
					{title}
				</h2>
				{#if badge}
					{@render badge()}
				{/if}
			</div>
			{#if subtitle}
				<p class="text-[13px] leading-snug text-[var(--text-secondary)]">{subtitle}</p>
			{/if}
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-2">
			{#if actions}
				{@render actions()}
			{/if}
			{#if hasTableToggle && table}
				<div
					role="group"
					aria-label="Toggle between chart and table for {title}"
					class="inline-flex rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5"
				>
					<button
						type="button"
						onclick={() => (showTable = false)}
						aria-pressed={!showTable}
						class={cn(
							'h-7 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors duration-150',
							!showTable
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
								: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
						)}
					>
						Chart
					</button>
					<button
						type="button"
						onclick={() => (showTable = true)}
						aria-pressed={showTable}
						class={cn(
							'h-7 rounded-[6px] px-2.5 text-[12px] font-medium transition-colors duration-150',
							showTable
								? 'bg-[var(--bg-raised)] text-[var(--text-primary)]'
								: 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
						)}
					>
						Data
					</button>
				</div>
			{/if}
		</div>
	</div>

	<div class="mt-5 flex-1">
		{#if showTable && table}
			{@render table()}
		{:else}
			{@render children()}
		{/if}
	</div>

	{#if footnote || asOf}
		<div
			class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--text-muted)]"
		>
			<span>{footnote ?? ''}</span>
			{#if asOf}
				<span class="tabular-nums">As of {asOf}</span>
			{/if}
		</div>
	{/if}
</section>
