<script lang="ts">
	import { ArrowLeft } from '@lucide/svelte';
	import OpportunityDetailPanel from '#lib/components/domain/OpportunityDetailPanel.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
	<title>{data.detail.job.title} — {data.detail.company.name} — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<div>
		<a
			href="/opportunities"
			class="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
		>
			<ArrowLeft class="size-3.5" />
			<span>Back to Opportunities</span>
		</a>
	</div>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<OpportunityDetailPanel
		detail={data.detail}
		todayIso={data.todayIso}
		defaultResumeVersion={data.defaultResumeVersion}
	/>
</div>
