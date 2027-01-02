<script lang="ts">
	import { X } from '@lucide/svelte';
	import { tick, type Snippet } from 'svelte';

	let {
		open = $bindable(false),
		title,
		subtitle,
		onClose,
		children,
		headerActions
	}: {
		open?: boolean;
		title: string;
		subtitle?: string;
		onClose?: () => void;
		children: Snippet;
		headerActions?: Snippet;
	} = $props();

	const uid = $props.id();
	const titleId = `${uid}-title`;
	const descId = `${uid}-desc`;

	let closeButtonEl = $state<HTMLButtonElement | null>(null);
	let previousFocusEl: HTMLElement | null = null;

	$effect(() => {
		if (open) {
			previousFocusEl =
				document.activeElement instanceof HTMLElement ? document.activeElement : null;
			void tick().then(() => {
				closeButtonEl?.focus();
			});
		} else if (previousFocusEl) {
			const el = previousFocusEl;
			previousFocusEl = null;
			el.focus();
		}
	});

	function closeDrawer() {
		open = false;
		if (onClose) onClose();
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!open || e.key !== 'Escape') return;
		if (document.querySelector('[data-cs-dialog]')) return;
		e.preventDefault();
		closeDrawer();
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div class="fixed inset-0 z-50 flex items-end justify-end md:items-stretch">
		<button
			type="button"
			aria-label="Dismiss detail drawer"
			class="fixed inset-0 cursor-default border-0 bg-[var(--scrim)] p-0 backdrop-blur-[2px]"
			onclick={() => {
				if (!document.querySelector('[data-cs-dialog]')) {
					closeDrawer();
				}
			}}
		></button>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby={titleId}
			aria-describedby={subtitle ? descId : undefined}
			class="relative z-10 flex h-[92dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-lg)] border-t border-[var(--border-control)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)] md:h-full md:max-w-[600px] md:rounded-none md:border-t-0 md:border-l"
		>
			<div class="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
				<div class="h-1 w-9 rounded-full bg-[var(--border-control)]"></div>
			</div>

			<div
				class="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5 md:px-5 md:py-4"
			>
				<div class="min-w-0">
					<h2
						id={titleId}
						class="truncate font-display text-[19px] font-semibold text-[var(--text-primary)]"
					>
						{title}
					</h2>
					{#if subtitle}
						<p id={descId} class="mt-0.5 truncate text-[12.5px] text-[var(--text-secondary)]">
							{subtitle}
						</p>
					{/if}
				</div>
				<div class="flex shrink-0 items-center gap-2">
					{#if headerActions}
						{@render headerActions()}
					{/if}
					<button
						bind:this={closeButtonEl}
						type="button"
						onclick={closeDrawer}
						aria-label="Close detail drawer"
						class="inline-flex size-8 items-center justify-center rounded-full border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] md:rounded-[var(--radius-xs)]"
					>
						<X class="size-4" />
					</button>
				</div>
			</div>
			<div
				class="flex-1 overflow-y-auto px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-5"
			>
				{@render children()}
			</div>
		</div>
	</div>
{/if}
