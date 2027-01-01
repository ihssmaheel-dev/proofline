<script lang="ts">
	import { untrack } from 'svelte';
	import type { HTMLTextareaAttributes } from 'svelte/elements';
	import { cn } from '#lib/utils/cn';

	type TextareaInputHandler = NonNullable<HTMLTextareaAttributes['oninput']>;

	let {
		value = $bindable<string>(),
		defaultValue,
		mono = false,
		class: className = '',
		oninput,
		...rest
	}: Omit<HTMLTextareaAttributes, 'value' | 'defaultValue'> & {
		value?: string;
		defaultValue?: string | null;
		mono?: boolean;
	} = $props();

	let internalValue = $state(untrack(() => defaultValue ?? ''));
	const isControlled = $derived(value !== undefined);

	$effect(() => {
		if (!isControlled) {
			internalValue = defaultValue ?? '';
		}
	});

	const handleInput: TextareaInputHandler = (event) => {
		const next = event.currentTarget.value;
		if (isControlled) {
			value = next;
		} else {
			internalValue = next;
		}
		oninput?.(event);
	};
</script>

<textarea
	value={isControlled ? value : internalValue}
	oninput={handleInput}
	class={cn(
		'min-h-[76px] w-full resize-y appearance-none rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] p-3 text-[16px] text-[var(--text-primary)] transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:p-2.5 md:text-[13px]',
		mono && 'font-mono tabular-nums',
		className
	)}
	{...rest}
></textarea>
