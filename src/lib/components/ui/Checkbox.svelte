<script lang="ts">
	import { Checkbox as BitsCheckbox } from 'bits-ui';
	import { Check, Minus } from '@lucide/svelte';
	import { untrack, type Snippet } from 'svelte';
	import { cn } from '#lib/utils/cn';

	let {
		checked = $bindable<boolean>(),
		defaultChecked = false,
		indeterminate = false,
		id,
		name,
		value = 'true',
		ariaLabel,
		ariaRequired = false,
		disabled = false,
		class: className = '',
		label,
		onCheckedChange,
		children
	}: {
		checked?: boolean;
		defaultChecked?: boolean;
		indeterminate?: boolean;
		id?: string;
		name?: string;
		value?: string;
		ariaLabel?: string;
		ariaRequired?: boolean;
		disabled?: boolean;
		class?: string;
		label?: string;
		onCheckedChange?: (checked: boolean) => void;
		children?: Snippet;
	} = $props();

	let internalChecked = $state(untrack(() => defaultChecked));
	const isControlled = $derived(checked !== undefined);

	$effect(() => {
		if (!isControlled) {
			internalChecked = defaultChecked;
		}
	});

	let currentChecked = $derived(isControlled ? checked : internalChecked);

	const fallbackId = $props.id();
	let controlId = $derived(id ?? fallbackId);
</script>

<div class={cn('inline-flex items-start gap-2.5', className)}>
	<BitsCheckbox.Root
		id={controlId}
		checked={currentChecked}
		{indeterminate}
		{name}
		{value}
		{disabled}
		aria-label={ariaLabel}
		aria-required={ariaRequired ? 'true' : undefined}
		onCheckedChange={(next) => {
			if (isControlled) {
				checked = next;
			} else {
				internalChecked = next;
			}
			if (onCheckedChange) onCheckedChange(next);
		}}
		class="mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border border-[var(--border-control)] bg-[var(--bg-raised)] text-[var(--brand-fg)] transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-[var(--brand)] data-[state=checked]:bg-[var(--brand)] data-[state=indeterminate]:border-[var(--brand)] data-[state=indeterminate]:bg-[var(--brand)] md:size-4"
	>
		{#snippet children({ checked: isChecked, indeterminate: isIndet })}
			{#if isIndet}
				<Minus class="size-3 stroke-[2.5]" aria-hidden="true" />
			{:else if isChecked}
				<Check class="size-3 stroke-[2.5]" aria-hidden="true" />
			{/if}
		{/snippet}
	</BitsCheckbox.Root>

	{#if label || children}
		<label
			for={controlId}
			class="cursor-pointer text-[13.5px] leading-snug text-[var(--text-primary)] select-none md:text-[13px]"
		>
			{#if children}
				{@render children()}
			{:else if label}
				{label}
			{/if}
		</label>
	{/if}
</div>
