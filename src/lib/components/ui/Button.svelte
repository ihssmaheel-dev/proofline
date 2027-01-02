<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils/cn';

	type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
	type Size = 'sm' | 'md' | 'lg';

	let {
		variant = 'secondary',
		size = 'md',
		pending = false,
		type = 'button',
		class: className = '',
		disabled = false,
		children,
		...rest
	}: HTMLButtonAttributes & {
		variant?: Variant;
		size?: Size;
		pending?: boolean;
		children?: Snippet;
	} = $props();

	const variantClasses: Record<Variant, string> = {
		primary:
			'bg-[var(--brand)] text-[var(--brand-fg)] border border-transparent hover:bg-[var(--brand-hover)] shadow-[var(--shadow-sm)]',
		secondary:
			'bg-[var(--bg-raised)] text-[var(--text-primary)] border border-[var(--border-control)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-strong)]',
		ghost:
			'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]',
		danger:
			'bg-[var(--status-critical-bg)] text-[var(--status-critical-fg)] border border-[var(--status-critical-border)] hover:opacity-90'
	};

	const sizeClasses: Record<Size, string> = {
		sm: 'h-9 md:h-7 px-3 md:px-2.5 text-[12.5px] md:text-[12px] gap-1.5',
		md: 'h-10 md:h-8 px-3.5 md:px-3 text-[13.5px] md:text-[12.5px] gap-1.5',
		lg: 'h-11 md:h-9 px-4 text-[14px] md:text-[13px] gap-2'
	};
</script>

<button
	{type}
	disabled={disabled || pending}
	aria-busy={pending ? 'true' : undefined}
	class={cn(
		'inline-flex shrink-0 touch-manipulation items-center justify-center rounded-[var(--radius-control)] font-medium whitespace-nowrap transition-[transform,background-color,border-color,color,opacity,box-shadow] duration-150 select-none hover:-translate-y-px hover:shadow-[2px_2px_0_var(--border-strong)] active:translate-y-0 active:scale-[0.97] active:shadow-none disabled:pointer-events-none disabled:opacity-45',
		variantClasses[variant],
		sizeClasses[size],
		className
	)}
	{...rest}
>
	{#if pending}
		<span
			aria-hidden="true"
			class="inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
		></span>
	{/if}
	{#if children}
		{@render children()}
	{/if}
</button>
