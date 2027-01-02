<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	let {
		title,
		subtitle,
		countLabel,
		isEmpty = false,
		toolbar,
		head,
		body,
		mobileCards,
		empty,
		footer,
		class: className = ''
	}: {
		title?: string;
		subtitle?: string;
		countLabel?: string | number;
		isEmpty?: boolean;
		toolbar?: Snippet;
		head: Snippet;
		body: Snippet;
		mobileCards?: Snippet;
		empty?: Snippet;
		footer?: Snippet;
		class?: string;
	} = $props();
</script>

<section class={cn('space-y-3', className)}>
	{#if isEmpty && empty}
		{@render empty()}
	{:else}
		{#if title || toolbar}
			<div class="flex flex-wrap items-center justify-between gap-2.5">
				{#if title}
					<div class="min-w-0">
						<div class="flex items-center gap-2">
							<h2
								class="font-display text-[17px] font-semibold tracking-tight text-[var(--text-primary)]"
							>
								{title}
							</h2>
							{#if countLabel}
								<span
									class="rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)] tabular-nums"
								>
									{countLabel}
								</span>
							{/if}
						</div>
						{#if subtitle}
							<p class="mt-0.5 text-[12px] text-[var(--text-muted)]">{subtitle}</p>
						{/if}
					</div>
				{/if}
				{#if toolbar}
					<div class="flex flex-wrap items-center gap-2">
						{@render toolbar()}
					</div>
				{/if}
			</div>
		{/if}

		<!-- Desktop & Tablet Structured DataTable -->
		<div
			class={cn(
				'overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-control)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]',
				mobileCards ? 'hidden md:block' : 'block'
			)}
		>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div
				class="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-inset"
				role="region"
				aria-label={title ? `${title} table` : 'Data table'}
				tabindex="0"
			>
				<table
					class="w-full border-collapse text-left text-[13px] [&_tbody]:divide-y [&_tbody]:divide-[var(--border-hairline)] [&_tbody_td]:px-4 [&_tbody_td]:py-[var(--table-py,12px)] [&_tbody_td]:align-middle [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-[var(--bg-hover)] [&_thead]:border-b-2 [&_thead]:border-[var(--border-strong)] [&_thead]:bg-[var(--bg-subtle)] [&_thead_th]:px-4 [&_thead_th]:py-2.5 [&_thead_th]:font-mono [&_thead_th]:text-[10px] [&_thead_th]:font-semibold [&_thead_th]:tracking-[0.12em] [&_thead_th]:whitespace-nowrap [&_thead_th]:text-[var(--text-secondary)] [&_thead_th]:uppercase"
				>
					<thead>
						{@render head()}
					</thead>
					<tbody>
						{@render body()}
					</tbody>
				</table>
			</div>
		</div>

		<!-- Native Mobile Card List -->
		{#if mobileCards}
			<div class="space-y-2.5 md:hidden">
				{@render mobileCards()}
			</div>
		{/if}

		{#if footer}
			<div>
				{@render footer()}
			</div>
		{/if}
	{/if}
</section>
