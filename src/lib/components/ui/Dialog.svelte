<script lang="ts">
	import { Dialog as BitsDialog } from 'bits-ui';
	import { X } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	let {
		open = $bindable(false),
		title,
		description,
		maxWidth = 'md:max-w-lg',
		children,
		footer
	}: {
		open?: boolean;
		title: string;
		description?: string;
		maxWidth?: string;
		children: Snippet;
		footer?: Snippet;
	} = $props();
</script>

<BitsDialog.Root bind:open>
	<BitsDialog.Portal>
		<BitsDialog.Overlay
			data-cs-dialog="true"
			class="fixed inset-0 z-[60] bg-[var(--scrim)] backdrop-blur-[2px] transition-opacity duration-200"
		/>
		<BitsDialog.Content
			data-cs-dialog="true"
			class={cn(
				'fixed inset-x-0 bottom-0 z-[60] flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-lg)] border-t border-[var(--border-control)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)] md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:max-h-[86dvh] md:w-[calc(100%-2rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[var(--radius-lg)] md:border',
				maxWidth
			)}
		>
			<!-- Mobile slide-up bottom sheet drag handle -->
			<div class="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
				<div class="h-1 w-9 rounded-full bg-[var(--border-control)]"></div>
			</div>

			<div
				class="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-4 py-3.5 md:px-5 md:py-4"
			>
				<div class="min-w-0">
					<BitsDialog.Title
						class="font-display text-[19px] font-semibold text-[var(--text-primary)]"
					>
						{title}
					</BitsDialog.Title>
					{#if description}
						<BitsDialog.Description class="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
							{description}
						</BitsDialog.Description>
					{/if}
				</div>
				<BitsDialog.Close
					aria-label="Close dialog"
					class="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:rounded-[var(--radius-xs)]"
				>
					<X class="size-4" />
				</BitsDialog.Close>
			</div>

			<div
				class="flex-1 overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-5"
			>
				{@render children()}
			</div>

			{#if footer}
				<div
					class="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5"
				>
					{@render footer()}
				</div>
			{/if}
		</BitsDialog.Content>
	</BitsDialog.Portal>
</BitsDialog.Root>
