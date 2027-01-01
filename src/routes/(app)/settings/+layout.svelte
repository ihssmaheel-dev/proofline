<script lang="ts">
	import { page } from '$app/state';
	import {
		Download,
		FileSpreadsheet,
		KeyRound,
		ShieldCheck,
		SlidersHorizontal
	} from '@lucide/svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	let pathname = $derived(page.url.pathname);
	let onImportPage = $derived(pathname.startsWith('/settings/import'));
	let pendingReview = $derived(data.navCounts?.pendingReview ?? 0);

	const settingsNav = [
		{
			href: '/settings#preferences',
			label: 'Workspace & Appearance',
			icon: SlidersHorizontal,
			match: 'settings' as const
		},
		{
			href: '/settings#integrations',
			label: 'API & MCP Tokens',
			icon: KeyRound,
			match: 'settings' as const
		},
		{
			href: '/settings#exports',
			label: 'Backups & Exports',
			icon: Download,
			match: 'settings' as const
		},
		{
			href: '/settings#security',
			label: 'Session Security',
			icon: ShieldCheck,
			match: 'settings' as const
		},
		{
			href: '/settings/import',
			label: 'Import & Reconcile',
			icon: FileSpreadsheet,
			match: 'import' as const
		}
	];
</script>

<div class="space-y-5">
	<!-- Unified Settings Header (Matches every other workspace screen width cleanly) -->
	<div
		class="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-hairline)] pb-4"
	>
		<div>
			<h1
				class="sr-only text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:not-sr-only"
			>
				Settings
			</h1>
			<p class="text-[12.5px] text-[var(--text-secondary)] md:mt-1">
				Workspace pacing &amp; appearance, scoped assistant credentials, safe workbook imports,
				backups, and session security.
			</p>
		</div>

		<a
			href="/api/v1/export?format=json"
			class="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] md:h-9 md:text-[12.5px]"
		>
			<Download class="size-3.5 text-[var(--text-muted)]" />
			<span>Full JSON Backup</span>
		</a>
	</div>

	<!-- Mobile & Tablet Underline Settings Navigation -->
	<nav
		aria-label="Settings sections"
		class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)] lg:hidden"
	>
		<a
			href="/settings"
			aria-current={!onImportPage ? 'page' : undefined}
			class={[
				'shrink-0 border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
				!onImportPage
					? 'border-[var(--text-primary)] text-[var(--text-primary)]'
					: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
			]}
		>
			General &amp; API
		</a>
		<a
			href="/settings/import"
			aria-current={onImportPage ? 'page' : undefined}
			class={[
				'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors',
				onImportPage
					? 'border-[var(--text-primary)] text-[var(--text-primary)]'
					: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
			]}
		>
			<span>Import &amp; Reconcile</span>
			{#if pendingReview > 0}
				<span
					class="rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--status-warning-fg)] tabular-nums"
				>
					{pendingReview}
				</span>
			{/if}
		</a>
	</nav>

	<!-- Real Two-Column Settings Shell (Desktop) -->
	<div class="grid gap-6 lg:grid-cols-[224px_minmax(0,1fr)] lg:items-start lg:gap-8">
		<nav aria-label="Settings categories" class="sticky top-[74px] hidden space-y-1 lg:block">
			{#each settingsNav as item (item.href)}
				{const Icon = $derived(item.icon)}
				{const active = $derived(
					item.match === 'import'
						? onImportPage
						: !onImportPage && item.href === '/settings#preferences'
				)}
				<a
					href={item.href}
					aria-current={item.match === 'import' && onImportPage ? 'page' : undefined}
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
					{#if item.match === 'import' && pendingReview > 0}
						<span
							class="rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--status-warning-fg)] tabular-nums"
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
