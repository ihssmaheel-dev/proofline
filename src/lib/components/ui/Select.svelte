<script lang="ts">
	import { Select as BitsSelect } from 'bits-ui';
	import { Check, ChevronDown } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { cn } from '#lib/utils/cn';

	export interface SelectOption {
		value: string;
		label: string;
		disabled?: boolean;
	}

	let {
		value = $bindable<string>(),
		defaultValue,
		options,
		name,
		id,
		ariaLabel,
		placeholder = 'Select an option',
		disabled = false,
		required = false,
		size = 'md',
		class: className = '',
		onValueChange
	}: {
		value?: string;
		defaultValue?: string;
		options: readonly SelectOption[];
		name?: string;
		id?: string;
		ariaLabel?: string;
		placeholder?: string;
		disabled?: boolean;
		required?: boolean;
		size?: 'sm' | 'md';
		class?: string;
		onValueChange?: (value: string) => void;
	} = $props();

	let internalValue = $state(untrack(() => defaultValue ?? ''));
	const isControlled = $derived(value !== undefined);

	$effect(() => {
		if (!isControlled && defaultValue !== undefined) {
			internalValue = defaultValue;
		}
	});

	let currentValue = $derived(isControlled ? value : internalValue);
	let selectedLabel = $derived(
		options.find((opt) => opt.value === currentValue)?.label ?? placeholder
	);

	const sizeClasses = {
		sm: 'h-9 md:h-8 px-2.5 text-[15px] md:text-[12.5px]',
		md: 'h-10 md:h-9 px-3 text-[15px] md:text-[13px]'
	};
</script>

<BitsSelect.Root
	type="single"
	value={currentValue}
	{name}
	{disabled}
	{required}
	items={[...options]}
	onValueChange={(next) => {
		if (isControlled) {
			value = next;
		} else {
			internalValue = next;
		}
		if (onValueChange) onValueChange(next);
	}}
>
	<BitsSelect.Trigger
		{id}
		aria-label={ariaLabel}
		class={cn(
			'inline-flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] text-left font-normal text-[var(--text-primary)] transition-[border-color,box-shadow] duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
			sizeClasses[size],
			className
		)}
	>
		<span
			class={cn(
				'truncate',
				!options.some((o) => o.value === currentValue) && 'text-[var(--text-muted)]'
			)}
		>
			{selectedLabel}
		</span>
		<ChevronDown class="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
	</BitsSelect.Trigger>

	<BitsSelect.Portal>
		<BitsSelect.Content
			sideOffset={4}
			class="z-[90] max-h-64 min-w-[var(--bits-select-anchor-width)] overflow-y-auto rounded-[var(--radius-panel)] border border-[var(--border-control)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-md)]"
		>
			<BitsSelect.Viewport>
				{#each options as opt (opt.value)}
					<BitsSelect.Item
						value={opt.value}
						label={opt.label}
						disabled={opt.disabled}
						class="flex min-h-[38px] cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[14px] text-[var(--text-primary)] outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-[var(--bg-hover)] md:min-h-[32px] md:text-[13px]"
					>
						{#snippet children({ selected })}
							<span class={cn('truncate', selected && 'font-medium')}>{opt.label}</span>
							{#if selected}
								<Check class="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
							{/if}
						{/snippet}
					</BitsSelect.Item>
				{/each}
			</BitsSelect.Viewport>
		</BitsSelect.Content>
	</BitsSelect.Portal>
</BitsSelect.Root>
