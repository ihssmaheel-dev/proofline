<script lang="ts">
	import { page } from '$app/state';
	import {
		Download,
		FileSpreadsheet,
		KeyRound,
		ShieldCheck,
		SlidersHorizontal
	} from '@lucide/svelte';
	import { PageHeader } from '#lib/components/ui';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let pathname = $derived(page.url.pathname);
	let activeTab = $derived.by(() => {
		if (pathname.startsWith('/settings/import')) return 'import';
		const tab = page.url.searchParams.get('tab');
		if (tab === 'tokens' || tab === 'import' || tab === 'exports' || tab === 'security') {
			return tab;
		}
		return 'preferences';
	});
	let pendingReview = $derived(data.navCounts?.pendingReview ?? 0);

	const settingsNav = [
		{
			id: 'preferences' as const,
			href: '/settings',
			label: 'Workspace & Appearance',
			shortLabel: 'Workspace',
			icon: SlidersHorizontal
		},
		{
			id: 'tokens' as const,
			href: '/settings?tab=tokens',
			label: 'API & MCP Tokens',
			shortLabel: 'API Tokens',
			icon: KeyRound
		},
		{
			id: 'import' as const,
			href: '/settings?tab=import',
			label: 'Import & Reconcile',
			shortLabel: 'Import',
			icon: FileSpreadsheet
		},
		{
			id: 'exports' as const,
			href: '/settings?tab=exports',
			label: 'Backups & Exports',
			shortLabel: 'Backups',
			icon: Download
		},
		{
			id: 'security' as const,
			href: '/settings?tab=security',
			label: 'Session Security',
			shortLabel: 'Security',
			icon: ShieldCheck
		}
	];
</script>

<div class="space-y-5">
	<PageHeader
		title="Settings"
		subtitle="Workspace pacing & appearance, scoped assistant credentials, workbook imports, backups, and session security."
	>
		{#snippet actions()}
			<a
				href="/api/v1/export?format=json"
				class="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)]"
			>
				<Download class="size-3.5 text-[var(--text-muted)]" />
				<span>Full JSON Backup</span>
			</a>
		{/snippet}
	</PageHeader>

	<!-- Mobile & Tablet Underline Settings Navigation (Switches tabs cleanly without scrolling away header) -->
	<nav
		aria-label="Settings sections"
		class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] lg:hidden"
	>
		{#each settingsNav as item (item.id)}
			{const active = $derived(activeTab === item.id)}
			<a
				href={item.href}
				data-sveltekit-noscroll
				aria-current={active ? 'page' : undefined}
				class={[
					'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
					active
						? 'border-[var(--text-primary)] text-[var(--text-primary)]'
						: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
				]}
			>
				<span>{item.shortLabel}</span>
				{#if item.id === 'import' && pendingReview > 0}
					<span
						class="rounded-[2px] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--status-warning-fg)] tabular-nums"
					>
						{pendingReview}
					</span>
				{/if}
			</a>
		{/each}
	</nav>

	<!-- Desktop Two-Column Settings Shell (In-place tab switches, header stays anchored at top) -->
	<div class="grid gap-6 lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-8">
		<nav aria-label="Settings categories" class="sticky top-[74px] hidden space-y-1 lg:block">
			{#each settingsNav as item (item.id)}
				{const Icon = $derived(item.icon)}
				{const active = $derived(activeTab === item.id)}
				<a
					href={item.href}
					data-sveltekit-noscroll
					aria-current={active ? 'page' : undefined}
					class={[
						'flex h-9 items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 text-[13px] font-medium transition-colors',
						active
							? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
							: 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
					]}
				>
					<span class="flex min-w-0 items-center gap-2.5">
						<Icon class="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
						<span class="truncate">{item.label}</span>
					</span>
					{#if item.id === 'import' && pendingReview > 0}
						<span
							class="rounded-[2px] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--status-warning-fg)] tabular-nums"
						>
							{pendingReview}
						</span>
					{/if}
				</a>
			{/each}
		</nav>

		<div class="min-w-0 space-y-6">
			{@render children()}
		</div>
	</div>
</div>
