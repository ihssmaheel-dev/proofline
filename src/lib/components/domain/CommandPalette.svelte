<script lang="ts">
	import { goto } from '$app/navigation';
	import { Dialog as BitsDialog } from 'bits-ui';
	import {
		Briefcase,
		Building2,
		CheckSquare,
		Compass,
		FileText,
		Search,
		Users,
		X
	} from '@lucide/svelte';

	let {
		open = $bindable(false)
	}: {
		open?: boolean;
	} = $props();

	let query = $state('');
	let loading = $state(false);
	let activeIdx = $state(0);
	let results = $state<{
		jobs: Array<{ id: string; title: string; companyName: string; country: string; score: number }>;
		applications: Array<{ id: string; companyName: string; roleTitle: string; status: string }>;
		contacts: Array<{ id: string; name: string; roleTitle: string | null }>;
		companies: Array<{ id: string; name: string; country: string | null }>;
	}>({ jobs: [], applications: [], contacts: [], companies: [] });

	const quickRoutes = [
		{ label: 'Today — Daily game plan', href: '/today', hint: 'Home' },
		{ label: 'Opportunities — Verified & pending roles', href: '/opportunities', hint: 'Pipeline' },
		{
			label: 'Applications — Submitted attempts & timeline',
			href: '/applications',
			hint: 'Tracker'
		},
		{ label: 'Resumes — Tailored versions, PDF & sharing', href: '/resumes', hint: 'Builder' },
		{ label: 'Contacts — Recruiters, companies & agencies', href: '/contacts', hint: 'Network' },
		{ label: 'Insights — Funnel, evidence & audit logs', href: '/insights', hint: 'Analytics' },
		{
			label: 'Settings — Preferences, credentials & import/export',
			href: '/settings',
			hint: 'Account'
		},
		{
			label: 'Import & Reconcile — Staging & review queue',
			href: '/settings/import',
			hint: 'Migration'
		}
	];

	let navigableHrefs = $derived.by(() => {
		if (!query.trim()) {
			return quickRoutes.map((r) => r.href);
		}
		return [
			...results.jobs.map((j) => `/opportunities/${j.id}`),
			...results.applications.map((a) => `/applications/${a.id}`),
			...results.contacts.map((c) => `/contacts?q=${encodeURIComponent(c.name)}`),
			...results.companies.map((c) => `/contacts?q=${encodeURIComponent(c.name)}`)
		];
	});

	let timer: ReturnType<typeof setTimeout> | null = null;
	let inFlightController: AbortController | null = null;
	let lastFetchedQuery = '';

	$effect(() => {
		if (open) {
			activeIdx = 0;
		} else {
			if (timer) clearTimeout(timer);
			inFlightController?.abort();
			inFlightController = null;
		}
	});

	function onQueryInput(value: string) {
		query = value;
		activeIdx = 0;
		if (timer) clearTimeout(timer);
		const clean = value.trim();
		if (clean.length < 2) {
			inFlightController?.abort();
			inFlightController = null;
			lastFetchedQuery = '';
			results = { jobs: [], applications: [], contacts: [], companies: [] };
			loading = false;
			return;
		}
		if (clean === lastFetchedQuery) {
			loading = false;
			return;
		}
		loading = true;
		timer = setTimeout(() => {
			inFlightController?.abort();
			const controller = new AbortController();
			inFlightController = controller;
			void (async () => {
				try {
					const res = await fetch(`/api/v1/search?q=${encodeURIComponent(clean)}`, {
						signal: controller.signal
					});
					if (res.ok && !controller.signal.aborted) {
						results = (await res.json()) as typeof results;
						lastFetchedQuery = clean;
						activeIdx = 0;
					}
				} catch (err) {
					if (err instanceof DOMException && err.name === 'AbortError') return;
				} finally {
					if (!controller.signal.aborted) {
						loading = false;
					}
				}
			})();
		}, 240);
	}

	async function navigateTo(href: string) {
		open = false;
		query = '';
		activeIdx = 0;
		await goto(href);
	}

	function handleInputKeydown(e: KeyboardEvent) {
		const count = navigableHrefs.length;
		if (count === 0) return;

		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeIdx = (activeIdx + 1) % count;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIdx = (activeIdx - 1 + count) % count;
		} else if (e.key === 'Enter') {
			const targetHref = navigableHrefs[activeIdx];
			if (targetHref) {
				e.preventDefault();
				void navigateTo(targetHref);
			}
		}
	}
</script>

<BitsDialog.Root bind:open>
	<BitsDialog.Portal>
		<BitsDialog.Overlay class="fixed inset-0 z-[70] bg-[var(--scrim)] backdrop-blur-[2px]" />
		<BitsDialog.Content
			class="fixed inset-x-0 bottom-0 z-[70] flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-[20px] border-t border-[var(--border-control)] bg-[var(--bg-elevated)] shadow-[var(--shadow-overlay)] md:inset-x-auto md:top-[14%] md:bottom-auto md:left-1/2 md:max-h-[75dvh] md:w-[calc(100%-2rem)] md:max-w-xl md:-translate-x-1/2 md:rounded-[var(--radius-lg)] md:border"
		>
			<div class="flex shrink-0 justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
				<div class="h-1 w-9 rounded-full bg-[var(--border-control)]"></div>
			</div>
			<BitsDialog.Title class="sr-only">Workspace search and navigation</BitsDialog.Title>
			<div
				class="flex shrink-0 items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3"
			>
				<Search class="size-4 shrink-0 text-[var(--text-muted)]" />
				<input
					type="search"
					value={query}
					oninput={(e) => onQueryInput(e.currentTarget.value)}
					onkeydown={handleInputKeydown}
					placeholder="Search opportunities, applications, contacts, companies..."
					aria-label="Global workspace search"
					class="w-full appearance-none bg-transparent text-[16px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none md:text-[14px] [&::-webkit-search-cancel-button]:appearance-none"
				/>
				<kbd
					aria-hidden="true"
					class="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)] md:inline"
				>
					ESC
				</kbd>
				<BitsDialog.Close
					aria-label="Close search palette"
					class="inline-flex size-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:size-7 md:rounded-[var(--radius-xs)]"
				>
					<X class="size-4" />
				</BitsDialog.Close>
			</div>

			<div class="flex-1 overflow-y-auto p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-2">
				{#if !query.trim()}
					<div class="px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
						Jump to section
					</div>
					{#each quickRoutes as item, i (item.href)}
						<button
							type="button"
							onclick={() => navigateTo(item.href)}
							onmouseenter={() => (activeIdx = i)}
							class="flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] text-[var(--text-primary)] md:min-h-[36px] md:text-[13px] {activeIdx ===
							i
								? 'bg-[var(--bg-hover)]'
								: 'hover:bg-[var(--bg-hover)]'}"
						>
							<span class="flex items-center gap-2.5">
								<Compass class="size-4 text-[var(--text-muted)]" />
								<span>{item.label}</span>
							</span>
							<span
								class="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]"
							>
								{item.hint}
							</span>
						</button>
					{/each}
				{:else if loading}
					<div class="px-3 py-8 text-center text-[13px] text-[var(--text-secondary)]">
						Searching workspace...
					</div>
				{:else if
					results.jobs.length === 0 &&
					results.applications.length === 0 &&
					results.contacts.length === 0 &&
					results.companies.length === 0
				}
					<div class="px-3 py-8 text-center text-[13px] text-[var(--text-secondary)]">
						No matching roles, applications, or contacts found for "{query}".
					</div>
				{:else}
					{#if results.jobs.length > 0}
						<div class="px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
							Opportunities
						</div>
						{#each results.jobs as job, jIdx (job.id)}
							<button
								type="button"
								onclick={() => navigateTo(`/opportunities/${job.id}`)}
								onmouseenter={() => (activeIdx = jIdx)}
								class="flex min-h-[46px] w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] md:min-h-[38px] md:text-[13px] {activeIdx ===
								jIdx
									? 'bg-[var(--bg-hover)]'
									: 'hover:bg-[var(--bg-hover)]'}"
							>
								<span class="flex min-w-0 items-center gap-2.5">
									<Briefcase class="size-4 shrink-0 text-[var(--text-muted)]" />
									<span class="truncate font-medium text-[var(--text-primary)]">{job.title}</span>
									<span class="truncate text-[var(--text-secondary)]">· {job.companyName}</span>
								</span>
								<span
									class="ml-3 shrink-0 font-mono text-[12px] text-[var(--text-secondary)] tabular-nums"
								>
									{job.country} · {job.score}
								</span>
							</button>
						{/each}
					{/if}

					{#if results.applications.length > 0}
						{const appOffset = $derived(results.jobs.length)}
						<div class="mt-2 px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
							Applications
						</div>
						{#each results.applications as app, aIdx (app.id)}
							{const idx = $derived(appOffset + aIdx)}
							<button
								type="button"
								onclick={() => navigateTo(`/applications/${app.id}`)}
								onmouseenter={() => (activeIdx = idx)}
								class="flex min-h-[46px] w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] md:min-h-[38px] md:text-[13px] {activeIdx ===
								idx
									? 'bg-[var(--bg-hover)]'
									: 'hover:bg-[var(--bg-hover)]'}"
							>
								<span class="flex min-w-0 items-center gap-2.5">
									<FileText class="size-4 shrink-0 text-[var(--text-muted)]" />
									<span class="truncate font-medium text-[var(--text-primary)]">
										{app.roleTitle}
									</span>
									<span class="truncate text-[var(--text-secondary)]">· {app.companyName}</span>
								</span>
								<span
									class="ml-3 shrink-0 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] capitalize"
								>
									{app.status}
								</span>
							</button>
						{/each}
					{/if}

					{#if results.contacts.length > 0}
						{const contactOffset = $derived(results.jobs.length + results.applications.length)}
						<div class="mt-2 px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
							Contacts
						</div>
						{#each results.contacts as contact, cIdx (contact.id)}
							{const idx = $derived(contactOffset + cIdx)}
							<button
								type="button"
								onclick={() => navigateTo(`/contacts?q=${encodeURIComponent(contact.name)}`)}
								onmouseenter={() => (activeIdx = idx)}
								class="flex min-h-[46px] w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] md:min-h-[38px] md:text-[13px] {activeIdx ===
								idx
									? 'bg-[var(--bg-hover)]'
									: 'hover:bg-[var(--bg-hover)]'}"
							>
								<span class="flex min-w-0 items-center gap-2.5">
									<Users class="size-4 shrink-0 text-[var(--text-muted)]" />
									<span class="truncate font-medium text-[var(--text-primary)]">
										{contact.name}
									</span>
									{#if contact.roleTitle}
										<span class="truncate text-[var(--text-secondary)]">· {contact.roleTitle}</span>
									{/if}
								</span>
							</button>
						{/each}
					{/if}

					{#if results.companies.length > 0}
						{const companyOffset = $derived(
							results.jobs.length + results.applications.length + results.contacts.length
						)}
						<div class="mt-2 px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
							Companies
						</div>
						{#each results.companies as company, coIdx (company.id)}
							{const idx = $derived(companyOffset + coIdx)}
							<button
								type="button"
								onclick={() => navigateTo(`/contacts?q=${encodeURIComponent(company.name)}`)}
								onmouseenter={() => (activeIdx = idx)}
								class="flex min-h-[46px] w-full items-center justify-between rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] md:min-h-[38px] md:text-[13px] {activeIdx ===
								idx
									? 'bg-[var(--bg-hover)]'
									: 'hover:bg-[var(--bg-hover)]'}"
							>
								<span class="flex min-w-0 items-center gap-2.5">
									<Building2 class="size-4 shrink-0 text-[var(--text-muted)]" />
									<span class="truncate font-medium text-[var(--text-primary)]">
										{company.name}
									</span>
								</span>
								<span class="text-[12px] text-[var(--text-secondary)]">
									{company.country ?? '—'}
								</span>
							</button>
						{/each}
					{/if}
				{/if}
			</div>

			<div
				class="hidden items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-4 py-2 text-[11.5px] text-[var(--text-muted)] md:flex"
			>
				<span class="flex items-center gap-1.5">
					<CheckSquare class="size-3.5" />
					↑↓ to highlight · Enter to open
				</span>
				<span>Esc to close</span>
			</div>
		</BitsDialog.Content>
	</BitsDialog.Portal>
</BitsDialog.Root>
