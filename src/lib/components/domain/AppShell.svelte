<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { DropdownMenu } from 'bits-ui';
	import {
		BarChart3,
		BookOpenCheck,
		CalendarCheck2,
		Check,
		ChevronLeft,
		ChevronRight,
		Compass,
		Download,
		Ellipsis,
		FileText,
		LogOut,
		Monitor,
		Moon,
		Plus,
		Search,
		ScrollText,
		Settings,
		Sun,
		Users
	} from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import CommandPalette from './CommandPalette.svelte';
	import { BrandMark, Dialog } from '#lib/components/ui';

	interface BeforeInstallPromptEvent extends Event {
		prompt: () => Promise<void>;
		userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
	}

	let {
		ownerName,
		lastSyncLabel,
		lastSyncStatus = null,
		density = 'comfortable',
		themePref = 'system',
		navCounts = {
			openTasks: 0,
			actionableOpportunities: 0,
			activeApplications: 0,
			pendingReview: 0
		},
		children
	}: {
		ownerName: string;
		lastSyncLabel: string;
		lastSyncStatus?: string | null;
		density?: 'comfortable' | 'dense';
		themePref?: 'light' | 'dark' | 'system';
		navCounts?: {
			openTasks: number;
			actionableOpportunities: number;
			activeApplications: number;
			pendingReview: number;
		};
		children: Snippet;
	} = $props();

	let sidebarCollapsed = $state(false);
	let commandOpen = $state(false);
	let quickCreateOpen = $state(false);
	let mobileMoreOpen = $state(false);
	let hydrated = $state(false);
	let weekToday = $state(0);
	let todayLabel = $state('');
	let theme = $state<'light' | 'dark' | 'system'>('system');
	let installPromptEvent = $state<BeforeInstallPromptEvent | null>(null);

	$effect(() => {
		hydrated = true;
		const now = new Date();
		weekToday = (now.getDay() + 6) % 7;
		todayLabel = now
			.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' })
			.toUpperCase();
		try {
			sidebarCollapsed = localStorage.getItem('proofline-sidebar-collapsed') === 'true';
			const storedTheme = localStorage.getItem('proofline-theme');
			if (storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system') {
				theme = storedTheme;
			} else {
				theme = themePref;
			}
		} catch {
			theme = themePref;
		}
	});

	function handleBeforeInstallPrompt(e: Event) {
		e.preventDefault();
		installPromptEvent = e as BeforeInstallPromptEvent;
	}

	async function triggerInstall() {
		if (!installPromptEvent) return;
		await installPromptEvent.prompt();
		await installPromptEvent.userChoice;
		installPromptEvent = null;
	}

	function toggleSidebar() {
		sidebarCollapsed = !sidebarCollapsed;
		try {
			localStorage.setItem('proofline-sidebar-collapsed', String(sidebarCollapsed));
		} catch {
			// Ignore storage restrictions
		}
	}

	function isDarkEffective(): boolean {
		if (theme === 'dark') return true;
		if (theme === 'light') return false;
		if (typeof document !== 'undefined') {
			return document.documentElement.classList.contains('dark');
		}
		return false;
	}

	function setTheme(next: 'light' | 'dark' | 'system') {
		theme = next;
		try {
			localStorage.setItem('proofline-theme', next);
			const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
			const useDark = next === 'dark' || (next === 'system' && prefersDark);
			document.documentElement.classList.toggle('dark', useDark);
		} catch {
			// Ignore storage restrictions
		}
	}

	function toggleQuickTheme() {
		setTheme(isDarkEffective() ? 'light' : 'dark');
	}

	function handleGlobalKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			commandOpen = !commandOpen;
		}
	}

	function isActive(href: string): boolean {
		const path = page.url.pathname;
		return path === href || path.startsWith(`${href}/`);
	}

	const navItems = [
		{
			href: '/today',
			label: 'Today',
			shortLabel: 'Today',
			icon: CalendarCheck2,
			countKey: 'openTasks' as const
		},
		{
			href: '/preparation',
			label: 'Daily Preparation',
			shortLabel: 'Prep',
			icon: BookOpenCheck,
			countKey: null
		},
		{
			href: '/opportunities',
			label: 'Opportunities',
			shortLabel: 'Roles',
			icon: Compass,
			countKey: 'actionableOpportunities' as const
		},
		{
			href: '/applications',
			label: 'Applications',
			shortLabel: 'Apps',
			icon: FileText,
			countKey: 'activeApplications' as const
		},
		{
			href: '/resumes',
			label: 'Resumes',
			shortLabel: 'Resumes',
			icon: ScrollText,
			countKey: null
		},
		{ href: '/contacts', label: 'Contacts', shortLabel: 'People', icon: Users, countKey: null },
		{
			href: '/insights',
			label: 'Insights',
			shortLabel: 'Insights',
			icon: BarChart3,
			countKey: null
		}
	];

	const mobilePrimaryNav = [
		navItems[0], // Today
		navItems[1], // Prep
		navItems[2], // Roles
		navItems[3] // Apps
	];

	let currentSectionLabel = $derived.by(() => {
		const path = page.url.pathname;
		if (path.startsWith('/settings')) return 'Settings';
		return navItems.find((item) => isActive(item.href))?.label ?? 'Workspace';
	});

	let isImportSubroute = $derived(
		page.url.pathname.startsWith('/settings/import') ||
			(page.url.pathname === '/settings' && page.url.searchParams.get('tab') === 'import')
	);

	let syncDotClass = $derived.by(() => {
		if (navCounts.pendingReview > 0) return 'bg-[var(--status-warning-fg)]';
		if (!lastSyncStatus) return 'bg-[var(--text-muted)]';
		if (lastSyncStatus === 'completed') return 'bg-[var(--status-positive-fg)]';
		if (lastSyncStatus === 'failed') return 'bg-[var(--status-critical-fg)]';
		return 'bg-[var(--status-warning-fg)]';
	});
</script>

<svelte:window onkeydown={handleGlobalKeydown} onbeforeinstallprompt={handleBeforeInstallPrompt} />

<div
	data-hydrated={hydrated ? 'true' : 'false'}
	data-density={density}
	style="--row-height: {density === 'dense' ? '44px' : '52px'};"
	class="flex min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)]"
>
	<!-- Desktop & Tablet Collapsible Sidebar Rail -->
	<aside
		aria-label="Workspace sidebar"
		class="hidden shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] transition-[width] duration-150 md:sticky md:top-0 md:flex md:h-dvh md:overflow-y-auto {sidebarCollapsed
			? 'w-[58px]'
			: 'w-[236px]'}"
	>
		<div
			class="flex h-[54px] shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-3.5"
		>
			{#if !sidebarCollapsed}
				<a href="/today" class="flex items-center gap-2.5 text-[var(--text-primary)]">
					<span
						class="inline-flex size-[26px] items-center justify-center rounded-[var(--radius-xs)] bg-[var(--brand)] text-[var(--brand-fg)] shadow-[var(--shadow-sm)]"
					>
						<BrandMark class="size-4" />
					</span>
					<span class="font-display text-[19px] leading-none font-semibold tracking-tight">
						Proofline
					</span>
				</a>
				<div class="flex items-center gap-1.5">
					<span
						class="rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold tracking-[0.1em] text-[var(--text-muted)] uppercase"
					>
						Owner
					</span>
					<button
						type="button"
						onclick={toggleSidebar}
						aria-label="Collapse sidebar"
						class="inline-flex size-6 items-center justify-center rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
					>
						<ChevronLeft class="size-3.5" />
					</button>
				</div>
			{:else}
				<a
					href="/today"
					aria-label="Proofline Home"
					class="mx-auto inline-flex size-7 items-center justify-center rounded-[var(--radius-xs)] bg-[var(--brand)] text-[var(--brand-fg)] shadow-[var(--shadow-sm)]"
				>
					<BrandMark class="size-4" />
				</a>
			{/if}
		</div>

		<nav aria-label="Primary navigation" class="flex-1 space-y-0.5 p-2.5">
			{#each navItems as item, idx (item.href)}
				{const Icon = $derived(item.icon)}
				{const active = $derived(isActive(item.href))}
				{const count = $derived(item.countKey ? navCounts[item.countKey] : 0)}
				<a
					href={item.href}
					aria-current={active ? 'page' : undefined}
					title={sidebarCollapsed ? item.label : undefined}
					class="relative flex h-8 items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 text-[13px] font-medium transition-colors duration-150 {active
						? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
						: 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}"
				>
					<span
						aria-hidden="true"
						class="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-full {active
							? 'bg-[var(--accent)]'
							: 'bg-transparent'}"
					></span>
					<span class="flex min-w-0 items-center gap-2.5">
						{#if !sidebarCollapsed}
							<span
								class="w-4 shrink-0 font-mono text-[9px] font-semibold tabular-nums {active
									? 'text-[var(--accent)]'
									: 'text-[var(--text-muted)]'}"
							>
								{String(idx + 1).padStart(2, '0')}
							</span>
						{/if}
						<Icon class="size-4 shrink-0" aria-hidden="true" />
						{#if !sidebarCollapsed}
							<span class="truncate">{item.label}</span>
						{/if}
					</span>
					{#if !sidebarCollapsed && item.countKey !== null}
						<span
							class="rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--text-secondary)] tabular-nums"
						>
							{count}
						</span>
					{/if}
				</a>
			{/each}

			{#if !sidebarCollapsed}
				<div
					class="px-2.5 pt-3.5 pb-1 font-mono text-[10px] font-semibold tracking-[0.14em] text-[var(--text-muted)] uppercase"
				>
					Workspace
				</div>
			{:else}
				<div class="my-2 h-px bg-[var(--border-hairline)]"></div>
			{/if}

			<a
				href="/settings"
				aria-current={isActive('/settings') ? 'page' : undefined}
				title={sidebarCollapsed ? 'Settings' : undefined}
				class="flex h-8 items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 text-[13px] font-medium transition-colors duration-150 {isActive(
					'/settings'
				)
					? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
					: 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}"
			>
				<span class="flex min-w-0 items-center gap-2.5">
					<Settings class="size-4 shrink-0" aria-hidden="true" />
					{#if !sidebarCollapsed}
						<span class="truncate">Settings</span>
					{/if}
				</span>
				{#if !sidebarCollapsed && navCounts.pendingReview > 0}
					<span
						title="{navCounts.pendingReview} pending review"
						class="rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[var(--status-warning-fg)] tabular-nums"
					>
						{navCounts.pendingReview}
					</span>
				{/if}
			</a>
		</nav>

		<div class="space-y-2 border-t border-[var(--border-hairline)] p-2.5">
			{#if !sidebarCollapsed}
				<div aria-hidden="true">
					<div class="flex items-center justify-between gap-1">
						{#each ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as dayLabel, dayIdx (dayIdx)}
							<span
								class="grid size-6 place-items-center border font-mono text-[9px] font-semibold {dayIdx ===
								weekToday
									? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--brand-fg)]'
									: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-muted)]'}"
							>
								{dayLabel}
							</span>
						{/each}
					</div>
					<p
						class="mt-1.5 text-center font-mono text-[9px] tracking-[0.16em] text-[var(--text-muted)] uppercase"
					>
						{todayLabel}
					</p>
				</div>
				<a
					href="/settings?tab=import"
					class="flex h-7 items-center gap-2 rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text-primary)]"
				>
					<span class="size-1.5 shrink-0 rounded-full {syncDotClass}"></span>
					<span class="truncate tabular-nums">
						{lastSyncLabel}{navCounts.pendingReview > 0
							? ` · ${navCounts.pendingReview} review`
							: ''}
					</span>
				</a>

				<div class="grid grid-cols-2 gap-1.5">
					<button
						type="button"
						onclick={toggleQuickTheme}
						class="inline-flex h-7 items-center justify-center gap-1.5 rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-control)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
					>
						{#if isDarkEffective()}
							<Sun class="size-3.5" />
							<span>Light</span>
						{:else}
							<Moon class="size-3.5" />
							<span>Dark</span>
						{/if}
					</button>

					<form method="POST" action="/logout">
						<button
							type="submit"
							class="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-control)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
						>
							<LogOut class="size-3.5" />
							<span>Sign out</span>
						</button>
					</form>
				</div>
			{:else}
				<button
					type="button"
					onclick={toggleSidebar}
					aria-label="Expand sidebar"
					title="Expand sidebar"
					class="flex h-8 w-full items-center justify-center rounded-[var(--radius-xs)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
				>
					<ChevronRight class="size-4" />
				</button>
			{/if}
		</div>
	</aside>

	<!-- Main Workspace Column -->
	<div class="flex min-w-0 flex-1 flex-col pb-20 md:pb-0">
		<!-- Desktop Frosted Topbar -->
		<header
			class="sticky top-0 z-20 hidden h-[54px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-frosted)] px-6 md:flex"
		>
			<div class="flex min-w-0 items-center gap-2 text-[13.5px]">
				<span class="shrink-0 font-medium text-[var(--text-muted)]">Proofline</span>
				<span class="shrink-0 text-[var(--border-strong)]">/</span>
				{#if isImportSubroute}
					<a
						href="/settings"
						class="shrink-0 font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
					>
						Settings
					</a>
					<span class="shrink-0 text-[var(--border-strong)]">/</span>
					<span
						class="truncate font-display text-[16px] font-semibold tracking-tight text-[var(--text-primary)]"
					>
						Import &amp; Reconcile
					</span>
				{:else}
					<span
						class="truncate font-display text-[16px] font-semibold tracking-tight text-[var(--text-primary)]"
					>
						{currentSectionLabel}
					</span>
				{/if}
			</div>

			<div class="flex shrink-0 items-center gap-2">
				{#if installPromptEvent}
					<button
						type="button"
						onclick={triggerInstall}
						class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 text-[12px] font-medium text-[var(--accent)] hover:opacity-90"
					>
						<Download class="size-3.5" />
						<span>Install App</span>
					</button>
				{/if}

				<button
					type="button"
					onclick={() => (commandOpen = true)}
					title="Search workspace (Ctrl+K)"
					class="inline-flex h-8 items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 text-[12.5px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text-primary)]"
				>
					<span class="flex items-center gap-1.5">
						<Search class="size-3.5" aria-hidden="true" />
						<span>Search...</span>
					</span>
					<kbd
						aria-hidden="true"
						class="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-px font-mono text-[10.5px] text-[var(--text-muted)]"
					>
						Ctrl K
					</kbd>
				</button>

				<!-- + Quick Create Menu -->
				<DropdownMenu.Root>
					<DropdownMenu.Trigger
						class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand)] px-3 text-[12.5px] font-medium text-[var(--brand-fg)] shadow-[var(--shadow-sm)] hover:bg-[var(--brand-hover)]"
					>
						<Plus class="size-3.5" />
						<span>New</span>
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content
							align="end"
							sideOffset={6}
							class="z-50 min-w-[204px] rounded-[var(--radius-panel)] border border-[var(--border-control)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-md)]"
						>
							<DropdownMenu.Item
								onSelect={() => void goto('/today?add=1')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<CalendarCheck2 class="size-3.5 text-[var(--text-muted)]" />
								<span>New Action</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => void goto('/opportunities?add=1')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<Compass class="size-3.5 text-[var(--text-muted)]" />
								<span>New Opportunity</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => void goto('/applications?add=1')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<FileText class="size-3.5 text-[var(--text-muted)]" />
								<span>Record Application</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => void goto('/contacts?add=1')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<Users class="size-3.5 text-[var(--text-muted)]" />
								<span>New Contact</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => void goto('/resumes')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<ScrollText class="size-3.5 text-[var(--text-muted)]" />
								<span>New Resume</span>
							</DropdownMenu.Item>
							<DropdownMenu.Separator class="my-1 h-px bg-[var(--border-hairline)]" />
							<DropdownMenu.Item
								onSelect={() => void goto('/preparation')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<CalendarCheck2 class="size-3.5 text-[var(--accent)]" />
								<span>Daily Preparation</span>
							</DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>

				<!-- Owner Account & Theme Menu -->
				<DropdownMenu.Root>
					<DropdownMenu.Trigger
						aria-label="{ownerName} — Account and appearance menu"
						class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
					>
						<span class="max-w-[110px] truncate">{ownerName}</span>
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal>
						<DropdownMenu.Content
							align="end"
							sideOffset={6}
							class="z-50 min-w-[208px] rounded-[var(--radius-panel)] border border-[var(--border-control)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-md)]"
						>
							<div class="px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
								Appearance ({theme})
							</div>
							<DropdownMenu.Item
								onSelect={() => setTheme('light')}
								class="flex cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<span class="flex items-center gap-2">
									<Sun class="size-3.5 text-[var(--text-muted)]" />
									<span>Light theme</span>
								</span>
								{#if theme === 'light'}
									<Check class="size-3.5 text-[var(--accent)]" />
								{/if}
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => setTheme('dark')}
								class="flex cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<span class="flex items-center gap-2">
									<Moon class="size-3.5 text-[var(--text-muted)]" />
									<span>Dark theme</span>
								</span>
								{#if theme === 'dark'}
									<Check class="size-3.5 text-[var(--accent)]" />
								{/if}
							</DropdownMenu.Item>
							<DropdownMenu.Item
								onSelect={() => setTheme('system')}
								class="flex cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<span class="flex items-center gap-2">
									<Monitor class="size-3.5 text-[var(--text-muted)]" />
									<span>System default</span>
								</span>
								{#if theme === 'system'}
									<Check class="size-3.5 text-[var(--accent)]" />
								{/if}
							</DropdownMenu.Item>

							<DropdownMenu.Separator class="my-1 h-px bg-[var(--border-hairline)]" />

							<DropdownMenu.Item
								onSelect={() => void goto('/settings')}
								class="flex cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none data-[highlighted]:bg-[var(--bg-hover)]"
							>
								<Settings class="size-3.5 text-[var(--text-muted)]" />
								<span>Settings &amp; Import</span>
							</DropdownMenu.Item>

							<form method="POST" action="/logout" class="mt-0.5">
								<button
									type="submit"
									class="flex w-full cursor-pointer items-center gap-2 rounded-[var(--radius-xs)] px-2.5 py-1.5 text-left text-[12.5px] text-[var(--status-critical-fg)] hover:bg-[var(--status-critical-bg)]"
								>
									<LogOut class="size-3.5" />
									<span>Sign out</span>
								</button>
							</form>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			</div>
		</header>

		<!-- Mobile Native Frosted Topbar -->
		<header
			class="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-frosted)] px-3.5 pt-[max(8px,env(safe-area-inset-top))] pb-2 md:hidden"
		>
			<div class="flex min-w-0 items-center gap-2">
				<span class="truncate text-[18px] font-semibold tracking-tight text-[var(--text-primary)]">
					{currentSectionLabel}
				</span>
				<a
					href="/settings?tab=import"
					aria-label={
						navCounts.pendingReview > 0
							? `${navCounts.pendingReview} pending import review`
							: 'Sync status OK'
					}
					class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px] font-medium text-[var(--text-secondary)]"
				>
					<span class="size-1.5 rounded-full {syncDotClass}"></span>
					<span class="tabular-nums">
						{navCounts.pendingReview > 0 ? navCounts.pendingReview : 'OK'}
					</span>
				</a>
			</div>

			<div class="flex shrink-0 items-center gap-0.5">
				<button
					type="button"
					onclick={() => (commandOpen = true)}
					aria-label="Search workspace"
					class="inline-flex size-10 items-center justify-center rounded-full text-[var(--text-primary)] active:scale-95"
				>
					<Search class="size-[18px]" />
				</button>
				<button
					type="button"
					onclick={() => (quickCreateOpen = true)}
					aria-label="Quick create"
					class="mx-0.5 inline-flex size-8 items-center justify-center rounded-full bg-[var(--brand)] text-[var(--brand-fg)] shadow-[var(--shadow-sm)] active:scale-95"
				>
					<Plus class="size-4" />
				</button>
				<a
					href="/settings"
					aria-label="Settings"
					class="inline-flex size-10 items-center justify-center rounded-full text-[var(--text-primary)] active:scale-95"
				>
					<Settings class="size-[18px]" />
				</a>
			</div>
		</header>

		<!-- Main Full-Width Page Container -->
		<main class="w-full min-w-0 flex-1 px-4 py-4 md:px-6 md:py-4">
			{@render children()}
		</main>
	</div>

	<!-- Mobile 5-Tab Thumb-Zone Bottom Bar -->
	<nav
		aria-label="Mobile navigation"
		class="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--border-hairline)] bg-[var(--bg-raised)] px-1 pt-1 pb-[max(6px,env(safe-area-inset-bottom))] md:hidden"
	>
		{#each mobilePrimaryNav as item (item.href)}
			{const Icon = $derived(item.icon)}
			{const active = $derived(isActive(item.href))}
			<a
				href={item.href}
				aria-current={active ? 'page' : undefined}
				class="relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] transition-colors {active
					? 'text-[var(--text-primary)]'
					: 'text-[var(--text-muted)]'}"
			>
				{#if active}
					<span
						aria-hidden="true"
						class="absolute top-0 h-[2px] w-5 rounded-full bg-[var(--accent)]"
					></span>
				{/if}
				<Icon class="size-[18px]" aria-hidden="true" />
				<span class="font-mono text-[9px] font-semibold tracking-[0.1em] uppercase">
					{item.shortLabel}
				</span>
			</a>
		{/each}

		<button
			type="button"
			onclick={() => (mobileMoreOpen = true)}
			aria-label="More pages"
			class="relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] transition-colors {isActive(
				'/contacts'
			) ||
			isActive('/resumes') ||
			isActive('/insights') ||
			isActive('/settings')
				? 'text-[var(--text-primary)]'
				: 'text-[var(--text-muted)]'}"
		>
			{#if
				isActive('/contacts') ||
				isActive('/resumes') ||
				isActive('/insights') ||
				isActive('/settings')
			}
				<span
					aria-hidden="true"
					class="absolute top-0 h-[2px] w-5 rounded-full bg-[var(--accent)]"
				></span>
			{/if}
			<Ellipsis class="size-[18px]" aria-hidden="true" />
			<span class="font-mono text-[9px] font-semibold tracking-[0.1em] uppercase">More</span>
			{#if navCounts.pendingReview > 0}
				<span
					aria-label="{navCounts.pendingReview} pending review items"
					class="absolute top-1 right-[calc(50%-16px)] inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[var(--status-warning-fg)] px-1 font-mono text-[9.5px] font-semibold text-white tabular-nums"
				>
					{navCounts.pendingReview}
				</span>
			{/if}
		</button>
	</nav>
</div>

<CommandPalette bind:open={commandOpen} />

<!-- Mobile More Drawer Sheet -->
<Dialog bind:open={mobileMoreOpen} title="More workspace" maxWidth="md:max-w-sm">
	<div class="space-y-2">
		<a
			href="/resumes"
			onclick={() => (mobileMoreOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<ScrollText class="size-4 text-[var(--text-muted)]" />
			<span>Resumes &amp; PDF Builder</span>
		</a>
		<a
			href="/contacts"
			onclick={() => (mobileMoreOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Users class="size-4 text-[var(--text-muted)]" />
			<span>Contacts &amp; Target Companies</span>
		</a>
		<a
			href="/insights"
			onclick={() => (mobileMoreOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<BarChart3 class="size-4 text-[var(--text-muted)]" />
			<span>Insights &amp; Evidence</span>
		</a>
		<a
			href="/settings"
			onclick={() => (mobileMoreOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Settings class="size-4 text-[var(--text-muted)]" />
			<span>Settings, API &amp; Import</span>
		</a>
		<button
			type="button"
			onclick={() => {
				toggleQuickTheme();
				mobileMoreOpen = false;
			}}
			class="flex min-h-[46px] w-full items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			{#if isDarkEffective()}
				<Sun class="size-4 text-[var(--text-muted)]" />
				<span>Switch to Light theme</span>
			{:else}
				<Moon class="size-4 text-[var(--text-muted)]" />
				<span>Switch to Dark theme</span>
			{/if}
		</button>
	</div>
</Dialog>

<!-- Mobile Quick Create Bottom Sheet -->
<Dialog bind:open={quickCreateOpen} title="Quick create" maxWidth="md:max-w-sm">
	<div class="space-y-2">
		<a
			href="/today?add=1"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Plus class="size-4 text-[var(--text-muted)]" />
			<span>New Action (Today)</span>
		</a>
		<a
			href="/opportunities?add=1"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Plus class="size-4 text-[var(--text-muted)]" />
			<span>New Opportunity Lead</span>
		</a>
		<a
			href="/applications?add=1"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Plus class="size-4 text-[var(--text-muted)]" />
			<span>Record Application</span>
		</a>
		<a
			href="/contacts?add=1"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<Plus class="size-4 text-[var(--text-muted)]" />
			<span>New Contact / Company</span>
		</a>
		<a
			href="/resumes"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<ScrollText class="size-4 text-[var(--text-muted)]" />
			<span>New Resume</span>
		</a>
		<a
			href="/preparation"
			onclick={() => (quickCreateOpen = false)}
			class="flex min-h-[46px] items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3.5 text-[14px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
		>
			<CalendarCheck2 class="size-4 text-[var(--accent)]" />
			<span>Daily Preparation</span>
		</a>

		{#if installPromptEvent}
			<button
				type="button"
				onclick={() => {
					quickCreateOpen = false;
					void triggerInstall();
				}}
				class="flex min-h-[46px] w-full items-center gap-3 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 text-[14px] font-medium text-[var(--accent)]"
			>
				<Download class="size-4" />
				<span>Install Proofline App</span>
			</button>
		{/if}
	</div>
</Dialog>
