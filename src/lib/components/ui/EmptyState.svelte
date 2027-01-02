<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		action
	}: {
		title: string;
		description: string;
		action?: Snippet;
	} = $props();
</script>

<div
	class="rounded-[var(--radius-panel)] border border-dashed border-[var(--border-control)] bg-[var(--bg-subtle)]/50 px-6 py-8 text-center"
>
	<h3 class="font-display text-[18px] font-semibold text-[var(--text-primary)]">{title}</h3>
	<p class="mx-auto mt-1.5 max-w-md text-[13px] text-[var(--text-secondary)]">
		{description}
	</p>
	{#if action}
		<div class="mt-4 flex justify-center">
			{@render action()}
		</div>
	{/if}
</div>
