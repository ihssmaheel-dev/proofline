<script lang="ts">
	import { FileSpreadsheet, Upload } from '@lucide/svelte';
	import { cn } from '#lib/utils/cn';

	let {
		id,
		name,
		accept = '.xlsx,.csv,.json',
		placeholder = 'Choose .xlsx, .csv, or .json file',
		required = false,
		class: className = ''
	}: {
		id: string;
		name: string;
		accept?: string;
		placeholder?: string;
		required?: boolean;
		class?: string;
	} = $props();

	let selectedName = $state<string | null>(null);
	let selectedSize = $state<number | null>(null);

	function formatSize(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	}
</script>

<div class={cn('relative', className)}>
	<input
		{id}
		{name}
		type="file"
		{accept}
		{required}
		onchange={(e) => {
			const file = e.currentTarget.files?.[0];
			selectedName = file?.name ?? null;
			selectedSize = file?.size ?? null;
		}}
		class="sr-only"
	/>
	<label
		for={id}
		class="flex min-h-[42px] cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-control)] border border-dashed border-[var(--border-control)] bg-[var(--bg-subtle)]/60 px-3 py-2 text-[13px] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
	>
		<span class="flex min-w-0 items-center gap-2 text-[var(--text-primary)]">
			<FileSpreadsheet class="size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
			<span class={cn('truncate', !selectedName && 'text-[var(--text-secondary)]')}>
				{selectedName ?? placeholder}
			</span>
		</span>
		<span
			class="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2 py-1 font-mono text-[11.5px] font-medium text-[var(--text-primary)]"
		>
			<Upload class="size-3" aria-hidden="true" />
			<span>{selectedSize !== null ? formatSize(selectedSize) : 'Browse'}</span>
		</span>
	</label>
</div>
