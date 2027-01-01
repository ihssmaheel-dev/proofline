<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils/cn';

	type Size = 'sm' | 'md' | 'lg';
	type InputEventHandler = NonNullable<HTMLInputAttributes['oninput']>;

	let {
		value = $bindable<string>(),
		defaultValue,
		size = 'md',
		mono = false,
		class: className = '',
		containerClass = '',
		leadingIcon,
		trailing,
		oninput,
		...rest
	}: Omit<HTMLInputAttributes, 'size' | 'value' | 'defaultValue'> & {
		value?: string;
		defaultValue?: string | number | null;
		size?: Size;
		mono?: boolean;
		containerClass?: string;
		leadingIcon?: Snippet;
		trailing?: Snippet;
	} = $props();

	let internalValue = $state(untrack(() => (defaultValue != null ? String(defaultValue) : '')));
	const isControlled = $derived(value !== undefined);

	$effect(() => {
		if (!isControlled) {
			internalValue = defaultValue != null ? String(defaultValue) : '';
		}
	});

	const sizeClasses: Record<Size, string> = {
		sm: 'h-9 md:h-8 text-[16px] md:text-[12.5px]',
		md: 'h-10 md:h-9 text-[16px] md:text-[13px]',
		lg: 'h-11 md:h-10 text-[16px] md:text-[13.5px]'
	};

	const handleInput: InputEventHandler = (event) => {
		const next = event.currentTarget.value;
		if (isControlled) {
			value = next;
		} else {
			internalValue = next;
		}
		oninput?.(event);
	};
</script>

<div class={cn('relative flex w-full items-center', containerClass)}>
	{#if leadingIcon}
		<span
			aria-hidden="true"
			class="pointer-events-none absolute left-3 flex items-center text-[var(--text-muted)]"
		>
			{@render leadingIcon()}
		</span>
	{/if}
	<input
		value={isControlled ? value : internalValue}
		oninput={handleInput}
		class={cn(
			'w-full appearance-none rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[var(--text-primary)] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:[color-scheme:dark] [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-65 [&::-webkit-search-cancel-button]:appearance-none',
			sizeClasses[size],
			mono && 'font-mono tabular-nums',
			leadingIcon && 'pl-9',
			trailing && 'pr-9',
			className
		)}
		{...rest}
	/>
	{#if trailing}
		<span class="absolute right-2.5 flex items-center">
			{@render trailing()}
		</span>
	{/if}
</div>
