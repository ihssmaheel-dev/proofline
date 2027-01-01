<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		CheckCircle2,
		ExternalLink,
		Mail,
		Pencil,
		Plus,
		Search,
		ShieldAlert,
		ShieldCheck,
		X
	} from '@lucide/svelte';
	import { stageLabel } from '#lib/components/domain/status-meta';
	import {
		Button,
		Checkbox,
		DataTable,
		Dialog,
		Drawer,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let contactModalOpen = $state(false);
	let companyModalOpen = $state(false);
	let draftModalOpen = $state(false);
	let inspectingContactId = $state<string | null>(null);
	let qInput = $derived(data.filters.q);

	let editingContact = $state<PageData['contacts'][number] | null>(null);
	let editingCompany = $state<PageData['companies'][number] | null>(null);
	let draftContact = $state<PageData['contacts'][number] | null>(null);

	let inspectedContact = $derived(
		inspectingContactId ? (data.contacts.find((c) => c.id === inspectingContactId) ?? null) : null
	);
	let inspectDrawerOpen = $derived(Boolean(inspectedContact));

	// Controlled UI inputs inside dialogs
	let contactConfidence = $state('unverified');
	let contactIsVerified = $state(false);
	let companyResearchStatus = $state('discovered');
	let companyInterestLevel = $state('medium');
	let companySponsorRecord = $state('unknown');
	let draftChannel = $state('email');

	$effect(() => {
		if (page.url.searchParams.get('add') === '1') {
			editingContact = null;
			contactConfidence = 'unverified';
			contactIsVerified = false;
			contactModalOpen = true;
			void goto('/contacts', { replace: true, reset: false });
		}
	});

	const confidenceOptions: SelectOption[] = [
		{ value: 'unverified', label: 'Unverified' },
		{ value: 'likely', label: 'Likely (Public mention)' },
		{ value: 'verified', label: 'Verified (Official domain)' }
	];

	const researchStatusOptions: SelectOption[] = [
		{ value: 'discovered', label: 'Discovered' },
		{ value: 'researching', label: 'Researching' },
		{ value: 'target', label: 'Target Company' },
		{ value: 'applied', label: 'Applied' },
		{ value: 'deprioritized', label: 'Deprioritized' }
	];

	const interestLevelOptions: SelectOption[] = [
		{ value: 'high', label: 'High' },
		{ value: 'medium', label: 'Medium' },
		{ value: 'low', label: 'Low' }
	];

	const sponsorRecordOptions: SelectOption[] = [
		{ value: 'unknown', label: 'Unknown' },
		{ value: 'documented', label: 'Documented track record' },
		{ value: 'likely', label: 'Likely' },
		{ value: 'no', label: 'No' }
	];

	const channelOptions: SelectOption[] = [
		{ value: 'email', label: 'Email' },
		{ value: 'linkedin', label: 'LinkedIn message' },
		{ value: 'other', label: 'Other' }
	];

	function buildUrl(overrides: Record<string, string | boolean | null>) {
		const sp = new URLSearchParams();
		const tab = overrides.tab !== undefined ? overrides.tab : data.filters.tab;
		const q = overrides.q !== undefined ? overrides.q : qInput;
		const verified =
			overrides.verified !== undefined ? overrides.verified : data.filters.verifiedOnly;

		if (tab && tab !== 'contacts') sp.set('tab', String(tab));
		if (q && String(q).trim()) sp.set('q', String(q).trim());
		if (verified) sp.set('verified', '1');

		const qs = sp.toString();
		return `/contacts${qs ? `?${qs}` : ''}`;
	}

	function submitSearch(e: SubmitEvent) {
		e.preventDefault();
		void goto(buildUrl({}));
	}

	function openNewContact() {
		editingContact = null;
		contactConfidence = 'unverified';
		contactIsVerified = false;
		contactModalOpen = true;
	}

	function openEditContact(c: PageData['contacts'][number]) {
		editingContact = c;
		contactConfidence = c.confidence ?? 'unverified';
		contactIsVerified = Boolean(c.isVerified);
		contactModalOpen = true;
	}

	function openNewCompany() {
		editingCompany = null;
		companyResearchStatus = 'discovered';
		companyInterestLevel = 'medium';
		companySponsorRecord = 'unknown';
		companyModalOpen = true;
	}

	function openEditCompany(co: PageData['companies'][number]) {
		editingCompany = co;
		companyResearchStatus = co.researchStatus ?? 'discovered';
		companyInterestLevel = co.interestLevel ?? 'medium';
		companySponsorRecord = co.sponsorTrackRecord ?? 'unknown';
		companyModalOpen = true;
	}

	function openDraftModal(c: PageData['contacts'][number]) {
		draftContact = c;
		draftChannel = 'email';
		draftModalOpen = true;
	}

	const navTabs = $derived([
		{ id: 'contacts', label: 'Contacts', count: data.contacts.length },
		{ id: 'companies', label: 'Company Watchlist', count: data.companies.length },
		{ id: 'agencies', label: 'Agencies & References', count: data.agencies.length }
	]);
</script>

<svelte:head>
	<title>Contacts & Watchlist — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<!-- Page Header -->
	<div class="flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1
				class="sr-only text-[20px] font-semibold tracking-tight text-[var(--text-primary)] md:not-sr-only"
			>
				Contacts &amp; Target Companies
			</h1>
			<p class="text-[12.5px] text-[var(--text-secondary)] md:mt-1">
				Verified public outreach directory and company watchlist. No automated outbound emails are
				ever sent.
			</p>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<Button variant="secondary" size="md" onclick={openNewCompany}>
				<Plus class="size-4" />
				<span>Add company</span>
			</Button>
			<Button variant="primary" size="md" onclick={openNewContact}>
				<Plus class="size-4" />
				<span>Add contact</span>
			</Button>
		</div>
	</div>

	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	<!-- Underline Section Tabs -->
	<div
		aria-label="Contacts directory sections"
		class="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[var(--border-hairline)]"
	>
		{#each navTabs as t (t.id)}
			{const active = $derived(data.filters.tab === t.id)}
			<a
				href={buildUrl({ tab: t.id })}
				aria-current={active ? 'page' : undefined}
				class={[
					'-mb-px shrink-0 border-b-2 px-3 py-2 text-[12.5px] font-medium whitespace-nowrap',
					active
						? 'border-[var(--text-primary)] text-[var(--text-primary)]'
						: 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
				]}
			>
				{t.label}
				<span class="ml-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
					{t.count}
				</span>
			</a>
		{/each}
	</div>

	<!-- Search & Verified Filter -->
	<form onsubmit={submitSearch} class="flex flex-wrap items-center gap-2">
		<Input
			type="search"
			bind:value={qInput}
			aria-label="Search contacts and companies"
			placeholder="Search name, company, role, work email..."
			containerClass="flex-1 min-w-[200px] sm:max-w-xs"
		>
			{#snippet leadingIcon()}
				<Search class="size-3.5" />
			{/snippet}
		</Input>
		<Button type="submit" variant="secondary" size="md">Filter</Button>
		{#if data.filters.tab === 'contacts'}
			<a
				href={buildUrl({ verified: !data.filters.verifiedOnly })}
				class={[
					'inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-[12.5px] font-medium transition-colors md:h-9',
					data.filters.verifiedOnly
						? 'border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)]'
						: 'border-[var(--border-control)] bg-[var(--bg-raised)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
				]}
			>
				<ShieldCheck class="size-3.5" />
				<span>Verified only</span>
			</a>
		{/if}
		{#if data.filters.q}
			<a
				href={buildUrl({ q: '' })}
				class="inline-flex h-10 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:h-9"
			>
				<X class="size-3.5" />
				<span>Clear</span>
			</a>
		{/if}
	</form>

	<!-- TAB 1: CONTACTS (DataTable on Web, Native Cards on Mobile) -->
	{#if data.filters.tab === 'contacts'}
		<DataTable isEmpty={data.contacts.length === 0}>
			{#snippet empty()}
				<EmptyState
					title="No contacts match these filters"
					description="Save only public work emails and verified profiles, clearly tagged with verification status."
				>
					{#snippet action()}
						<Button variant="primary" size="md" onclick={openNewContact}>Add contact</Button>
					{/snippet}
				</EmptyState>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Contact</th>
					<th>Company &amp; Context</th>
					<th>Email &amp; Sources</th>
					<th>Verification</th>
					<th>Follow-up Drafts</th>
					<th class="text-right">Actions</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.contacts as contact (contact.id)}
					{const profileHref = $derived(safeExternalHref(contact.verifiedProfileUrl))}
					{const sourceHref = $derived(safeExternalHref(contact.sourceUrl))}
					{const latestInteraction = $derived(contact.interactions[0] ?? null)}
					<tr class={inspectingContactId === contact.id ? 'bg-[var(--accent-soft)]' : ''}>
						<td class="max-w-[270px] min-w-[190px]">
							<button
								type="button"
								onclick={() => (inspectingContactId = contact.id)}
								class="block max-w-full text-left leading-snug font-semibold text-[var(--text-primary)] hover:underline"
							>
								{contact.name}
							</button>
							<div class="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
								{contact.roleTitle ?? 'Role unlisted'}
							</div>
						</td>

						<td class="max-w-[240px]">
							<div class="truncate font-medium text-[var(--text-primary)]">
								{contact.companyName ?? 'Independent'}
							</div>
							{#if contact.contextText}
								<div class="truncate text-[11.5px] text-[var(--text-muted)]">
									{contact.contextText}
								</div>
							{/if}
						</td>

						<td class="max-w-[240px]">
							{#if contact.publicWorkEmail}
								<div class="truncate font-mono text-[12px] text-[var(--text-primary)]">
									{contact.publicWorkEmail}
								</div>
							{:else}
								<div class="inline-flex items-center gap-1 text-[12px] text-[var(--text-muted)]">
									<ShieldAlert class="size-3.5 shrink-0" />
									<span>No public email</span>
								</div>
							{/if}
							{#if profileHref || sourceHref}
								<div class="mt-1 flex items-center gap-2.5 text-[11.5px]">
									{#if profileHref}
										<a
											href={profileHref}
											target="_blank"
											rel="noopener noreferrer"
											class="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
										>
											<span>Profile</span>
											<ExternalLink class="size-3" />
										</a>
									{/if}
									{#if sourceHref}
										<a
											href={sourceHref}
											target="_blank"
											rel="noopener noreferrer"
											class="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
										>
											<span>Source</span>
											<ExternalLink class="size-3" />
										</a>
									{/if}
								</div>
							{/if}
						</td>

						<td class="whitespace-nowrap">
							<StatusBadge dot tone={contact.isVerified ? 'positive' : 'warning'}>
								{contact.isVerified ? 'Verified' : stageLabel(contact.confidence)}
							</StatusBadge>
						</td>

						<td class="whitespace-nowrap">
							{#if latestInteraction}
								<button
									type="button"
									onclick={() => (inspectingContactId = contact.id)}
									class="inline-flex items-center gap-1.5 hover:opacity-85"
								>
									<StatusBadge
										dot
										tone={
											latestInteraction.status === 'sent_manually'
												? 'positive'
												: latestInteraction.status === 'approved_by_owner'
													? 'brand'
													: 'warning'
										}
									>
										{stageLabel(latestInteraction.status)}
									</StatusBadge>
									{#if contact.interactions.length > 1}
										<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
											({contact.interactions.length})
										</span>
									{/if}
								</button>
							{:else}
								<span class="text-[12px] text-[var(--text-muted)]">None</span>
							{/if}
						</td>

						<td class="text-right whitespace-nowrap">
							<div class="inline-flex items-center justify-end gap-1.5">
								<Button variant="secondary" size="sm" onclick={() => openDraftModal(contact)}>
									<Mail class="size-3.5" />
									<span>Draft</span>
								</Button>
								<Button variant="ghost" size="sm" onclick={() => openEditContact(contact)}>
									<Pencil class="size-3.5" />
									<span>Edit</span>
								</Button>
							</div>
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.contacts as contact (contact.id)}
					{const profileHref = $derived(safeExternalHref(contact.verifiedProfileUrl))}
					{const latestInteraction = $derived(contact.interactions[0] ?? null)}
					<div class="mobile-card space-y-2.5">
						<div class="flex items-start justify-between gap-2.5">
							<button
								type="button"
								onclick={() => (inspectingContactId = contact.id)}
								class="min-w-0 flex-1 text-left"
							>
								<div class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{contact.name}
								</div>
								<div class="truncate text-[12px] text-[var(--text-secondary)]">
									{contact.roleTitle ?? 'Role unlisted'}
									{contact.companyName ? ` · ${contact.companyName}` : ''}
								</div>
							</button>

							<StatusBadge dot tone={contact.isVerified ? 'positive' : 'warning'}>
								{contact.isVerified ? 'Verified' : stageLabel(contact.confidence)}
							</StatusBadge>
						</div>

						{#if contact.contextText}
							<p class="text-[12px] text-[var(--text-secondary)]">{contact.contextText}</p>
						{/if}

						<div class="flex flex-wrap items-center justify-between gap-2 text-[12px]">
							{#if contact.publicWorkEmail}
								<span class="truncate font-mono text-[var(--text-primary)]">
									{contact.publicWorkEmail}
								</span>
							{:else}
								<span class="text-[var(--text-muted)]">No public email recorded</span>
							{/if}
							{#if profileHref}
								<a
									href={profileHref}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-1 font-medium text-[var(--accent)]"
								>
									<span>Profile</span>
									<ExternalLink class="size-3" />
								</a>
							{/if}
						</div>

						{#if latestInteraction}
							<div
								class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[12px]"
							>
								<span class="truncate font-medium text-[var(--text-primary)]">
									{latestInteraction.subjectSummary ??
										stageLabel(latestInteraction.interactionType)}
								</span>
								<StatusBadge
									tone={
										latestInteraction.status === 'sent_manually'
											? 'positive'
											: latestInteraction.status === 'approved_by_owner'
												? 'brand'
												: 'warning'
									}
								>
									{stageLabel(latestInteraction.status)}
								</StatusBadge>
							</div>
						{/if}

						<div class="grid grid-cols-3 gap-2 border-t border-[var(--border-hairline)] pt-2.5">
							<Button variant="secondary" size="sm" onclick={() => openDraftModal(contact)}>
								<Mail class="size-3.5" />
								<span>Draft</span>
							</Button>
							<Button variant="ghost" size="sm" onclick={() => (inspectingContactId = contact.id)}>
								<span>Details</span>
							</Button>
							<Button variant="ghost" size="sm" onclick={() => openEditContact(contact)}>
								<Pencil class="size-3.5" />
								<span>Edit</span>
							</Button>
						</div>
					</div>
				{/each}
			{/snippet}
		</DataTable>

		<!-- TAB 2: COMPANY WATCHLIST (DataTable on Web, Native Cards on Mobile) -->
	{:else if data.filters.tab === 'companies'}
		<DataTable isEmpty={data.companies.length === 0}>
			{#snippet empty()}
				<EmptyState
					title="No target companies saved"
					description="Track visa sponsorship track records, official career portals, and research priority."
				>
					{#snippet action()}
						<Button variant="primary" size="md" onclick={openNewCompany}>Add company</Button>
					{/snippet}
				</EmptyState>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Company</th>
					<th>Region &amp; Sector</th>
					<th>Research Status</th>
					<th>Sponsor Track Record</th>
					<th>Interest</th>
					<th class="text-right">Actions</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.companies as co (co.id)}
					{const careersHref = $derived(safeExternalHref(co.careersUrl))}
					<tr>
						<td class="max-w-[300px] min-w-[200px]">
							<div class="font-semibold text-[var(--text-primary)]">{co.name}</div>
							{#if co.notes}
								<div class="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">{co.notes}</div>
							{/if}
						</td>

						<td>
							<div class="text-[var(--text-primary)]">
								{co.country ?? 'INTL'}{co.city ? ` · ${co.city}` : ''}
							</div>
							<div class="text-[11.5px] text-[var(--text-muted)]">
								{co.industry ?? 'Sector unlisted'}
							</div>
						</td>

						<td>
							<StatusBadge
								tone={
									co.researchStatus === 'target' || co.researchStatus === 'applied'
										? 'brand'
										: co.researchStatus === 'deprioritized'
											? 'neutral'
											: 'info'
								}
							>
								{stageLabel(co.researchStatus)}
							</StatusBadge>
						</td>

						<td>
							<StatusBadge
								dot
								tone={
									co.sponsorTrackRecord === 'documented'
										? 'positive'
										: co.sponsorTrackRecord === 'no'
											? 'critical'
											: 'neutral'
								}
							>
								{stageLabel(co.sponsorTrackRecord)}
							</StatusBadge>
						</td>

						<td class="text-[12.5px] text-[var(--text-secondary)] capitalize">
							{stageLabel(co.interestLevel)}
						</td>

						<td class="text-right whitespace-nowrap">
							<div class="inline-flex items-center gap-1.5">
								{#if careersHref}
									<a
										href={careersHref}
										target="_blank"
										rel="noopener noreferrer"
										class="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
									>
										<span>Careers</span>
										<ExternalLink class="size-3" />
									</a>
								{/if}
								<Button variant="ghost" size="sm" onclick={() => openEditCompany(co)}>Edit</Button>
							</div>
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.companies as co (co.id)}
					{const careersHref = $derived(safeExternalHref(co.careersUrl))}
					<div class="mobile-card space-y-2">
						<div class="flex items-start justify-between gap-2.5">
							<div class="min-w-0 flex-1">
								<div class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{co.name}
								</div>
								<div class="truncate text-[12px] text-[var(--text-secondary)]">
									{co.country ?? 'INTL'}{co.city ? ` · ${co.city}` : ''}{co.industry
										? ` · ${co.industry}`
										: ''}
								</div>
							</div>
							<StatusBadge
								dot
								tone={
									co.sponsorTrackRecord === 'documented'
										? 'positive'
										: co.sponsorTrackRecord === 'no'
											? 'critical'
											: 'neutral'
								}
							>
								{stageLabel(co.sponsorTrackRecord)}
							</StatusBadge>
						</div>

						<div class="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
							<StatusBadge tone="brand">{stageLabel(co.researchStatus)}</StatusBadge>
							<span>· Interest: {stageLabel(co.interestLevel)}</span>
						</div>

						{#if co.notes}
							<p class="line-clamp-2 text-[12px] text-[var(--text-secondary)]">{co.notes}</p>
						{/if}

						<div
							class="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2"
						>
							{#if careersHref}
								<a
									href={careersHref}
									target="_blank"
									rel="noopener noreferrer"
									class="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)]"
								>
									<span>Careers portal</span>
									<ExternalLink class="size-3.5" />
								</a>
							{:else}
								<span></span>
							{/if}
							<Button variant="ghost" size="sm" onclick={() => openEditCompany(co)}>Edit</Button>
						</div>
					</div>
				{/each}
			{/snippet}
		</DataTable>

		<!-- TAB 3: AGENCIES & REFERENCES (DataTable on Web, Native Cards on Mobile) -->
	{:else}
		<DataTable isEmpty={data.agencies.length === 0}>
			{#snippet empty()}
				<EmptyState
					title="No agency references stored"
					description="Historical recruiter references imported from external notes appear here with verification warnings."
				/>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Agency / Reference</th>
					<th>Region</th>
					<th>Contact &amp; Website</th>
					<th>Verification</th>
					<th>Source Note &amp; Context</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.agencies as ag (ag.id)}
					{const webHref = $derived(safeExternalHref(ag.websiteUrl))}
					<tr>
						<td class="font-semibold text-[var(--text-primary)]">{ag.name}</td>
						<td class="font-mono text-[12px] text-[var(--text-secondary)]">{ag.region}</td>
						<td>
							{#if ag.contactEmail}
								<div class="font-mono text-[12px] text-[var(--text-primary)]">
									{ag.contactEmail}
								</div>
							{:else}
								<span class="text-[12px] text-[var(--text-muted)]">No email</span>
							{/if}
							{#if webHref}
								<a
									href={webHref}
									target="_blank"
									rel="noopener noreferrer"
									class="mt-0.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
								>
									<span>Website</span>
									<ExternalLink class="size-3" />
								</a>
							{/if}
						</td>
						<td class="whitespace-nowrap">
							<StatusBadge
								dot
								tone={
									ag.verificationStatus === 'verified'
										? 'positive'
										: ag.verificationStatus === 'unverified_screenshot'
											? 'warning'
											: 'neutral'
								}
							>
								{stageLabel(ag.verificationStatus)}
							</StatusBadge>
						</td>
						<td class="max-w-sm">
							{#if ag.sourceNote}
								<div class="text-[12px] text-[var(--text-secondary)]">{ag.sourceNote}</div>
							{/if}
							{#if ag.notes}
								<div class="text-[11.5px] text-[var(--text-muted)]">{ag.notes}</div>
							{/if}
							{#if !ag.sourceNote && !ag.notes}
								<span class="text-[12px] text-[var(--text-muted)]">—</span>
							{/if}
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.agencies as ag (ag.id)}
					{const webHref = $derived(safeExternalHref(ag.websiteUrl))}
					<div class="mobile-card space-y-2">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{ag.name}
								</div>
								<div class="font-mono text-[11.5px] text-[var(--text-muted)]">
									Region: {ag.region}
								</div>
							</div>
							<StatusBadge
								dot
								tone={
									ag.verificationStatus === 'verified'
										? 'positive'
										: ag.verificationStatus === 'unverified_screenshot'
											? 'warning'
											: 'neutral'
								}
							>
								{stageLabel(ag.verificationStatus)}
							</StatusBadge>
						</div>

						{#if ag.contactEmail}
							<div class="font-mono text-[12px] text-[var(--text-primary)]">{ag.contactEmail}</div>
						{/if}
						{#if ag.sourceNote}
							<p class="text-[12px] text-[var(--text-secondary)]">{ag.sourceNote}</p>
						{/if}
						{#if ag.notes}
							<p class="text-[12px] text-[var(--text-muted)]">{ag.notes}</p>
						{/if}
						{#if webHref}
							<a
								href={webHref}
								target="_blank"
								rel="noopener noreferrer"
								class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)]"
							>
								<span>Visit website</span>
								<ExternalLink class="size-3" />
							</a>
						{/if}
					</div>
				{/each}
			{/snippet}
		</DataTable>
	{/if}
</div>

<!-- Contact Details & Follow-up Drafts Drawer / Bottom Sheet -->
<Drawer
	open={inspectDrawerOpen}
	title={inspectedContact ? inspectedContact.name : 'Contact details'}
	subtitle={
		inspectedContact
			? `${inspectedContact.roleTitle ?? 'Contact'}${inspectedContact.companyName ? ` · ${inspectedContact.companyName}` : ''}`
			: undefined
	}
	onClose={() => (inspectingContactId = null)}
>
	{#if inspectedContact}
		{const profileHref = $derived(safeExternalHref(inspectedContact.verifiedProfileUrl))}
		{const sourceHref = $derived(safeExternalHref(inspectedContact.sourceUrl))}
		<div class="space-y-4">
			<div class="flex flex-wrap items-center gap-2">
				<StatusBadge dot tone={inspectedContact.isVerified ? 'positive' : 'warning'}>
					{inspectedContact.isVerified ? 'Verified' : stageLabel(inspectedContact.confidence)}
				</StatusBadge>
				<Button variant="secondary" size="sm" onclick={() => openDraftModal(inspectedContact)}>
					<Mail class="size-3.5" />
					<span>Draft follow-up</span>
				</Button>
				<Button variant="ghost" size="sm" onclick={() => openEditContact(inspectedContact)}>
					<Pencil class="size-3.5" />
					<span>Edit</span>
				</Button>
			</div>

			<dl
				class="space-y-2.5 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-3.5 text-[12.5px]"
			>
				<div>
					<dt class="text-[11px] font-medium text-[var(--text-muted)] uppercase">
						Public Work Email
					</dt>
					<dd class="mt-0.5 font-mono text-[var(--text-primary)]">
						{inspectedContact.publicWorkEmail ?? 'Unlisted'}
					</dd>
				</div>
				{#if inspectedContact.contextText}
					<div>
						<dt class="text-[11px] font-medium text-[var(--text-muted)] uppercase">Context</dt>
						<dd class="mt-0.5 text-[var(--text-secondary)]">{inspectedContact.contextText}</dd>
					</div>
				{/if}
				{#if profileHref || sourceHref}
					<div class="flex flex-wrap gap-3 pt-1">
						{#if profileHref}
							<a
								href={profileHref}
								target="_blank"
								rel="noopener noreferrer"
								class="inline-flex items-center gap-1 font-medium text-[var(--accent)] hover:underline"
							>
								<span>Verified profile</span>
								<ExternalLink class="size-3" />
							</a>
						{/if}
						{#if sourceHref}
							<a
								href={sourceHref}
								target="_blank"
								rel="noopener noreferrer"
								class="inline-flex items-center gap-1 text-[var(--text-muted)] hover:underline"
							>
								<span>Verification source</span>
								<ExternalLink class="size-3" />
							</a>
						{/if}
					</div>
				{/if}
			</dl>

			<div class="space-y-2.5">
				<h3 class="text-[13px] font-semibold text-[var(--text-primary)]">
					Follow-up Drafts &amp; Interactions ({inspectedContact.interactions.length})
				</h3>
				{#if inspectedContact.interactions.length === 0}
					<p class="text-[12.5px] text-[var(--text-muted)]">
						No drafts saved yet. Proofline saves drafts locally for manual copy-and-send.
					</p>
				{:else}
					<div class="space-y-2.5">
						{#each inspectedContact.interactions as item (item.id)}
							<div
								class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-3 text-[12.5px]"
							>
								<div class="flex items-center justify-between gap-2">
									<span class="font-semibold text-[var(--text-primary)]">
										{item.subjectSummary ?? stageLabel(item.interactionType)}
									</span>
									<StatusBadge
										tone={
											item.status === 'sent_manually'
												? 'positive'
												: item.status === 'approved_by_owner'
													? 'brand'
													: 'warning'
										}
									>
										{stageLabel(item.status)}
									</StatusBadge>
								</div>
								{#if item.draftText}
									<p class="mt-1.5 whitespace-pre-line text-[var(--text-secondary)]">
										{item.draftText}
									</p>
								{/if}
								{#if item.status !== 'sent_manually'}
									<div class="mt-2.5 flex flex-wrap gap-2">
										{#if item.status === 'draft'}
											<form method="POST" action="?/updateInteractionStatus" {@attach enhance()}>
												<input type="hidden" name="interactionId" value={item.id} />
												<input type="hidden" name="status" value="approved_by_owner" />
												<Button type="submit" variant="secondary" size="sm">Approve draft</Button>
											</form>
										{/if}
										<form method="POST" action="?/updateInteractionStatus" {@attach enhance()}>
											<input type="hidden" name="interactionId" value={item.id} />
											<input type="hidden" name="status" value="sent_manually" />
											<Button type="submit" variant="primary" size="sm">
												<CheckCircle2 class="size-3.5" />
												<span>Mark sent manually</span>
											</Button>
										</form>
									</div>
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</div>
	{/if}
</Drawer>

<!-- Add / Edit Contact Dialog -->
<Dialog
	bind:open={contactModalOpen}
	title={editingContact ? `Edit contact: ${editingContact.name}` : 'Add contact'}
	description="Only record public work emails or verified public profiles with clear provenance."
>
	<form
		id="upsert-contact-form"
		method="POST"
		action="?/upsertContact"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') contactModalOpen = false;
			};
		})}
		class="space-y-3"
	>
		{#if editingContact}
			<input type="hidden" name="id" value={editingContact.id} />
			<input type="hidden" name="version" value={editingContact.version} />
		{/if}

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label for="c-name" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
					Full name *
				</label>
				<Input
					id="c-name"
					name="name"
					required
					defaultValue={editingContact?.name ?? ''}
					placeholder="Jane Recruiter"
				/>
			</div>
			<div>
				<label
					for="c-company"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Company
				</label>
				<Input
					id="c-company"
					name="companyName"
					defaultValue={editingContact?.companyName ?? ''}
					placeholder="Acme Tech"
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label for="c-role" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
					Role / Title
				</label>
				<Input
					id="c-role"
					name="roleTitle"
					defaultValue={editingContact?.roleTitle ?? ''}
					placeholder="Engineering Recruiter"
				/>
			</div>
			<div>
				<label
					for="c-email"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Public work email
				</label>
				<Input
					id="c-email"
					name="publicWorkEmail"
					type="email"
					defaultValue={editingContact?.publicWorkEmail ?? ''}
					placeholder="talent@company.com"
					mono
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="c-profile"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Verified public profile URL
				</label>
				<Input
					id="c-profile"
					name="verifiedProfileUrl"
					type="url"
					defaultValue={editingContact?.verifiedProfileUrl ?? ''}
					placeholder="https://linkedin.com/in/..."
				/>
			</div>
			<div>
				<label
					for="c-source"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Verification source URL
				</label>
				<Input
					id="c-source"
					name="sourceUrl"
					type="url"
					defaultValue={editingContact?.sourceUrl ?? ''}
					placeholder="https://company.com/team"
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="c-confidence"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Confidence
				</label>
				<Select
					id="c-confidence"
					name="confidence"
					bind:value={contactConfidence}
					options={confidenceOptions}
				/>
			</div>
			<div class="flex items-end pb-1">
				<Checkbox
					id="c-verified"
					name="isVerified"
					value="true"
					bind:checked={contactIsVerified}
					label="Verified directly from official source"
				/>
			</div>
		</div>

		<div>
			<label
				for="c-context"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Context
			</label>
			<Textarea
				id="c-context"
				name="contextText"
				rows={2}
				defaultValue={editingContact?.contextText ?? ''}
				placeholder="Hiring manager for platform team, met via careers page..."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (contactModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="upsert-contact-form" variant="primary">Save contact</Button>
	{/snippet}
</Dialog>

<!-- Add / Edit Company Dialog -->
<Dialog
	bind:open={companyModalOpen}
	title={editingCompany ? `Edit company: ${editingCompany.name}` : 'Add target company'}
>
	<form
		id="upsert-company-form"
		method="POST"
		action="?/upsertCompany"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') companyModalOpen = false;
			};
		})}
		class="space-y-3"
	>
		{#if editingCompany}
			<input type="hidden" name="id" value={editingCompany.id} />
			<input type="hidden" name="version" value={editingCompany.version} />
		{/if}

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="co-name"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Company name *
				</label>
				<Input id="co-name" name="name" required defaultValue={editingCompany?.name ?? ''} />
			</div>
			<div>
				<label
					for="co-industry"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Industry
				</label>
				<Input
					id="co-industry"
					name="industry"
					defaultValue={editingCompany?.industry ?? ''}
					placeholder="SaaS / Developer Tools"
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="co-country"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Country
				</label>
				<Input
					id="co-country"
					name="country"
					defaultValue={editingCompany?.country ?? ''}
					placeholder="DE / SG / IN"
				/>
			</div>
			<div>
				<label
					for="co-city"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					City
				</label>
				<Input
					id="co-city"
					name="city"
					defaultValue={editingCompany?.city ?? ''}
					placeholder="Berlin"
				/>
			</div>
		</div>

		<div>
			<label
				for="co-careers"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Official careers portal URL
			</label>
			<Input
				id="co-careers"
				name="careersUrl"
				type="url"
				defaultValue={editingCompany?.careersUrl ?? ''}
				placeholder="https://careers.company.com"
			/>
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="co-status"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Research status
				</label>
				<Select
					id="co-status"
					name="researchStatus"
					bind:value={companyResearchStatus}
					options={researchStatusOptions}
				/>
			</div>
			<div>
				<label
					for="co-interest"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Interest
				</label>
				<Select
					id="co-interest"
					name="interestLevel"
					bind:value={companyInterestLevel}
					options={interestLevelOptions}
				/>
			</div>
			<div>
				<label
					for="co-sponsor"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Sponsor track
				</label>
				<Select
					id="co-sponsor"
					name="sponsorTrackRecord"
					bind:value={companySponsorRecord}
					options={sponsorRecordOptions}
				/>
			</div>
		</div>

		<div>
			<label for="co-notes" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Research notes
			</label>
			<Textarea
				id="co-notes"
				name="notes"
				rows={2}
				defaultValue={editingCompany?.notes ?? ''}
				placeholder="Visa policy, tech stack, engineering blog notes..."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (companyModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="upsert-company-form" variant="primary">Save company</Button>
	{/snippet}
</Dialog>

<!-- Draft Follow-Up Dialog -->
<Dialog
	bind:open={draftModalOpen}
	title={draftContact ? `Draft follow-up for ${draftContact.name}` : 'Draft follow-up'}
	description="Saved as a manual draft only — Proofline never sends outbound messages automatically."
>
	{#if draftContact}
		<form
			id="draft-followup-form"
			method="POST"
			action="?/draftFollowUp"
			{@attach enhance(() => {
				return async ({ result, update }) => {
					await update();
					if (result.type === 'success') draftModalOpen = false;
				};
			})}
			class="space-y-3"
		>
			<input type="hidden" name="contactId" value={draftContact.id} />

			<div>
				<label
					for="df-channel"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Channel
				</label>
				<Select id="df-channel" name="channel" bind:value={draftChannel} options={channelOptions} />
			</div>

			<div>
				<label
					for="df-subject"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Subject / Topic summary
				</label>
				<Input
					id="df-subject"
					name="subjectSummary"
					defaultValue="Follow-up regarding {draftContact.companyName ?? 'application'}"
				/>
			</div>

			<div>
				<label
					for="df-text"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Message draft *
				</label>
				<Textarea
					id="df-text"
					name="draftText"
					rows={4}
					required
					placeholder="Hi {draftContact.name}, following up on my application..."
				/>
			</div>
		</form>
	{/if}

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (draftModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="draft-followup-form" variant="primary">Save draft</Button>
	{/snippet}
</Dialog>
