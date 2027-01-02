<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import {
		Archive,
		ArrowRight,
		Bookmark,
		CheckCircle2,
		ExternalLink,
		Pencil,
		RotateCcw,
		ShieldAlert,
		ShieldCheck
	} from '@lucide/svelte';
	import { APPLICATION_STATUS_META, RECOMMENDATION_META, VISA_META } from './status-meta';
	import {
		Button,
		Checkbox,
		Dialog,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { safeExternalHref } from '#lib/utils/url';
	import type { getJobDetail } from '#lib/server/domain/jobs';

	type JobDetailData = NonNullable<Awaited<ReturnType<typeof getJobDetail>>>;

	let {
		detail,
		todayIso,
		defaultResumeVersion = 'v2026-fullstack-intl',
		actionPrefix = ''
	}: {
		detail: JobDetailData;
		todayIso: string;
		defaultResumeVersion?: string;
		actionPrefix?: string;
	} = $props();

	let applyModalOpen = $state(false);
	let archiveModalOpen = $state(false);
	let editModalOpen = $state(false);
	let unknownDate = $state(false);
	let confirmedSubmit = $state(false);
	let submitting = $state(false);
	let panelError = $state<string | null>(null);
	let panelNotice = $state<string | null>(null);

	let job = $derived(detail.job);
	let company = $derived(detail.company);
	let recMeta = $derived(
		RECOMMENDATION_META[job.recommendation] ?? {
			label: job.recommendation,
			tone: 'neutral' as const
		}
	);
	let visaMeta = $derived(
		VISA_META[job.visaCategory] ?? { label: job.visaCategory, tone: 'neutral' as const }
	);
	let safeUrl = $derived(safeExternalHref(job.officialUrl));
	let verifiedContacts = $derived(detail.contacts.filter((c) => c.isVerified));

	let editWorkMode = $state('hybrid');
	let editVisaCategory = $state('unknown');
	let editVerificationTier = $state('unverified');

	$effect(() => {
		void job.id;
		panelError = null;
		panelNotice = null;
		editWorkMode = job.workMode;
		editVisaCategory = job.visaCategory;
		editVerificationTier = job.verificationTier;
	});

	const workModeOptions: SelectOption[] = [
		{ value: 'hybrid', label: 'Hybrid' },
		{ value: 'remote', label: 'Remote' },
		{ value: 'onsite', label: 'Onsite' },
		{ value: 'unknown', label: 'Unknown' }
	];

	const visaOptions: SelectOption[] = [
		{ value: 'explicit_role_sponsor', label: 'Role-level sponsorship confirmed' },
		{ value: 'employer_possible', label: 'Employer may sponsor' },
		{ value: 'relocation_only', label: 'Relocation only' },
		{ value: 'unknown', label: 'Unknown' },
		{ value: 'not_needed', label: 'Not required (domestic)' },
		{ value: 'not_offered', label: 'No sponsorship' }
	];

	const tierOptions: SelectOption[] = [
		{ value: 'verified_official', label: 'Verified official portal' },
		{ value: 'verified_secondary', label: 'Verified secondary source' },
		{ value: 'unverified', label: 'Unverified' }
	];

	let scoreComponents = $derived.by(() => {
		if (!detail.latestAssessment) return null;
		try {
			return JSON.parse(detail.latestAssessment.componentScoresJson) as {
				skillAlignment: number;
				experienceAlignment: number;
				visaEligibility: number;
				locationPreference: number;
				freshness: number;
				sourceConfidence: number;
			};
		} catch {
			return null;
		}
	});

	function handleActionResult(noticeText: string): SubmitFunction {
		return () => {
			panelError = null;
			panelNotice = null;
			return async ({ update, result }) => {
				if (result.type === 'failure') {
					const errData = result.data as { error?: string } | undefined;
					panelError = errData?.error ?? 'Action failed.';
				} else if (result.type === 'success') {
					panelNotice = noticeText;
				}
				await update({ navigate: false });
			};
		};
	}
</script>

<div class="space-y-5">
	{#if panelError}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{panelError}
		</div>
	{/if}

	{#if panelNotice}
		<div
			role="status"
			class="rounded-[var(--radius-control)] border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-positive-fg)]"
		>
			{panelNotice}
		</div>
	{/if}

	<!-- Identity & Actions -->
	<div class="space-y-4">
		<div class="min-w-0">
			<div class="flex flex-wrap items-center gap-1.5">
				<StatusBadge dot tone={recMeta.tone}>{recMeta.label}</StatusBadge>
				<StatusBadge dot tone={visaMeta.tone}>{visaMeta.label}</StatusBadge>
				<span
					class="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)] tabular-nums"
				>
					Fit {job.priorityScore}/100
				</span>
			</div>
			<h2 class="mt-1.5 text-[18px] font-semibold tracking-tight text-[var(--text-primary)]">
				{job.title}
			</h2>
			<p class="mt-0.5 text-[13px] text-[var(--text-secondary)]">
				<span class="font-medium text-[var(--text-primary)]">{company.name}</span>
				<span>· {job.city ? `${job.city}, ` : ''}{job.country}</span>
				<span class="capitalize">· {job.workMode}</span>
			</p>
		</div>

		<!-- Primary Action Row -->
		<div
			class="flex flex-wrap items-center gap-2 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-3"
		>
			{#if safeUrl}
				<a
					href={safeUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] md:h-8 md:text-[12.5px]"
				>
					<span>Open official posting</span>
					<ExternalLink class="size-3.5" />
				</a>
			{:else}
				<span class="text-[12.5px] text-[var(--status-warning-fg)]">
					No verified http/https job URL on file
				</span>
			{/if}

			{#if detail.currentApplication}
				{const appMeta = $derived(
					APPLICATION_STATUS_META[detail.currentApplication.status] ?? {
						label: detail.currentApplication.status,
						tone: 'info' as const
					}
				)}
				<a
					href="/applications/{detail.currentApplication.id}"
					class="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand)] px-3.5 text-[13px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)] md:h-8 md:text-[12.5px]"
				>
					<CheckCircle2 class="size-4" />
					<span>Open application ({appMeta.label})</span>
					<ArrowRight class="size-3.5" />
				</a>
			{:else if job.opportunityStage !== 'archived'}
				<Button
					variant="primary"
					onclick={() => {
						confirmedSubmit = false;
						panelError = null;
						applyModalOpen = true;
					}}
				>
					<CheckCircle2 class="size-4" />
					<span>Mark as applied</span>
				</Button>
			{/if}

			<Button
				variant="secondary"
				size="md"
				onclick={() => {
					panelError = null;
					editModalOpen = true;
				}}
			>
				<Pencil class="size-3.5" />
				<span>Verify / edit</span>
			</Button>

			{#if
				job.opportunityStage !== 'saved' &&
				job.opportunityStage !== 'applied' &&
				job.opportunityStage !== 'archived'
			}
				<form
					method="POST"
					action="{actionPrefix}?/setStage"
					{@attach enhance(handleActionResult('Saved to shortlist.'))}
				>
					<input type="hidden" name="jobId" value={job.id} />
					<input type="hidden" name="stage" value="saved" />
					<input type="hidden" name="version" value={job.version} />
					<Button type="submit" variant="secondary" size="md">
						<Bookmark class="size-3.5" />
						<span>Save</span>
					</Button>
				</form>
			{/if}

			{#if job.opportunityStage === 'archived'}
				<form
					method="POST"
					action="{actionPrefix}?/restore"
					{@attach enhance(handleActionResult('Opportunity restored.'))}
				>
					<input type="hidden" name="jobId" value={job.id} />
					<Button type="submit" variant="secondary" size="md">
						<RotateCcw class="size-3.5" />
						<span>Restore</span>
					</Button>
				</form>
			{:else}
				<Button
					variant="ghost"
					size="md"
					onclick={() => {
						panelError = null;
						archiveModalOpen = true;
					}}
				>
					<Archive class="size-3.5" />
					<span>Archive</span>
				</Button>
			{/if}
		</div>
	</div>

	<!-- Key Evidence Grid -->
	<dl
		class="grid grid-cols-1 gap-3.5 rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 text-[12.5px] shadow-[var(--shadow-sm)] sm:grid-cols-2"
	>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">
				Visa &amp; eligibility evidence
			</dt>
			<dd class="mt-1 text-[var(--text-primary)]">
				{job.visaEvidence ??
					'Unknown — confirm sponsorship directly in official JD or with recruiter.'}
			</dd>
		</div>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">Freshness vs last checked</dt>
			<dd class="mt-1 font-mono text-[12px] text-[var(--text-primary)] tabular-nums">
				<div>Posted: {job.postedAt ?? 'Unknown'} ({job.freshnessText ?? 'no source wording'})</div>
				<div class="text-[var(--text-secondary)]">
					Checked: {job.checkedAt ? job.checkedAt.slice(0, 16).replace('T', ' ') : 'Not checked'}
				</div>
			</dd>
		</div>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">Experience requested</dt>
			<dd class="mt-1 text-[var(--text-primary)]">
				{job.experienceText ??
					(job.experienceMinYears !== null
						? `${job.experienceMinYears}${job.experienceMaxYears ? `–${job.experienceMaxYears}` : '+'} years`
						: 'Unknown')}
			</dd>
		</div>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">Advertised salary</dt>
			<dd class="mt-1 font-mono text-[12.5px] text-[var(--text-primary)] tabular-nums">
				{job.salaryText ??
					(job.salaryMin !== null
						? `${job.salaryCurrency ?? ''} ${job.salaryMin}${job.salaryMax ? `–${job.salaryMax}` : ''} / ${job.salaryPeriod ?? 'year'}`
						: 'Unknown (not advertised)')}
			</dd>
		</div>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">Verification tier</dt>
			<dd class="mt-1 inline-flex items-center gap-1.5 text-[var(--text-primary)]">
				{#if job.verificationTier === 'verified_official'}
					<ShieldCheck class="size-3.5 text-[var(--status-positive-fg)]" />
					<span>Verified official listing</span>
				{:else}
					<ShieldAlert class="size-3.5 text-[var(--status-warning-fg)]" />
					<span>{job.verificationTier.replace(/_/g, ' ')}</span>
				{/if}
			</dd>
		</div>
		<div>
			<dt class="text-[11.5px] font-medium text-[var(--text-muted)]">
				Source &amp; Requisition ID
			</dt>
			<dd class="mt-1 font-mono text-[12px] text-[var(--text-primary)]">
				{job.sourceName} · {job.externalRequisitionId ?? job.legacyId ?? '—'}
			</dd>
		</div>
	</dl>

	<!-- Why it fits / Gaps / Best evidence -->
	<div class="space-y-3.5">
		<div
			class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
		>
			<h3 class="text-[13.5px] font-semibold text-[var(--text-primary)]">Why it fits</h3>
			<p class="mt-1 text-[13px] leading-relaxed text-[var(--text-secondary)]">
				{job.whyItFits || 'No structured fit summary recorded yet.'}
			</p>
			{#if job.technicalFitText}
				<div class="mt-2.5 flex flex-wrap gap-1.5">
					{#each
						job.technicalFitText
							.split(',')
							.map((s) => s.trim())
							.filter(Boolean) as tech (tech)
					}
						<StatusBadge tone="neutral">{tech}</StatusBadge>
					{/each}
				</div>
			{/if}
		</div>

		<div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
			<div
				class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 p-3.5"
			>
				<h3 class="text-[12.5px] font-semibold text-[var(--text-primary)]">
					Gaps / what to confirm
				</h3>
				<p class="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
					{job.gapsToConfirm || 'No specific gaps flagged.'}
				</p>
			</div>

			<div
				class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/65 p-3.5"
			>
				<h3 class="text-[12.5px] font-semibold text-[var(--text-primary)]">Best resume evidence</h3>
				<p class="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
					{job.bestEvidenceText || 'No specific evidence linked yet.'}
				</p>
			</div>
		</div>
	</div>

	<!-- 6-Part Score Breakdown with Hairline Progress Bars -->
	{#if scoreComponents}
		{const rubricRows = $derived([
			{ label: 'Skills Alignment', val: scoreComponents.skillAlignment, max: 35 },
			{ label: 'Experience Alignment', val: scoreComponents.experienceAlignment, max: 20 },
			{ label: 'Visa Evidence', val: scoreComponents.visaEligibility, max: 20 },
			{ label: 'Location Preference', val: scoreComponents.locationPreference, max: 10 },
			{ label: 'Posting Freshness', val: scoreComponents.freshness, max: 10 },
			{ label: 'Source Confidence', val: scoreComponents.sourceConfidence, max: 5 }
		])}
		<div
			class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
		>
			<div class="flex items-center justify-between">
				<h3 class="text-[13.5px] font-semibold text-[var(--text-primary)]">
					Explainable fit score ({job.priorityScore}/100)
				</h3>
				<span class="font-mono text-[11px] text-[var(--text-muted)]">
					Rubric {detail.latestAssessment?.rubricVersion ?? 'v1.0'}
				</span>
			</div>
			<p class="mt-1 text-[12px] text-[var(--text-secondary)]">
				Weighted match rubric across evidence and eligibility constraints.
			</p>
			<div class="mt-3 space-y-2.5">
				{#each rubricRows as row (row.label)}
					{const pct = $derived(Math.min(100, Math.round((row.val / row.max) * 100)))}
					<div>
						<div class="mb-1 flex justify-between text-[12px] tabular-nums">
							<span class="text-[var(--text-secondary)]">{row.label}</span>
							<span class="font-mono font-medium text-[var(--text-primary)]">
								{row.val} / {row.max}
							</span>
						</div>
						<div class="h-1.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
							<div class="h-full rounded-full bg-[var(--accent)]" style="width: {pct}%;"></div>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- Verified Contacts -->
	<div
		class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
	>
		<div class="flex items-center justify-between">
			<h3 class="text-[13.5px] font-semibold text-[var(--text-primary)]">
				Recruiter &amp; company contacts
			</h3>
			<a
				href="/contacts?q={encodeURIComponent(company.name)}"
				class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
			>
				<span>Manage contacts</span>
				<ArrowRight class="size-3.5" aria-hidden="true" />
			</a>
		</div>
		{#if verifiedContacts.length === 0}
			<p class="mt-2 text-[12.5px] text-[var(--text-secondary)]">
				No verified contact on file for {company.name}. Search URLs and unverified leads are kept
				separate from verified people.
			</p>
		{:else}
			<ul class="mt-2.5 space-y-2">
				{#each verifiedContacts as contact (contact.id)}
					<li
						class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-[12.5px]"
					>
						<div>
							<span class="font-medium text-[var(--text-primary)]">{contact.name}</span>
							{#if contact.roleTitle}
								<span class="text-[var(--text-secondary)]">· {contact.roleTitle}</span>
							{/if}
						</div>
						<div class="flex items-center gap-3 font-mono text-[11.5px]">
							{#if contact.publicWorkEmail}
								<span>{contact.publicWorkEmail}</span>
							{/if}
							{#if safeExternalHref(contact.verifiedProfileUrl)}
								<a
									href={safeExternalHref(contact.verifiedProfileUrl)}
									target="_blank"
									rel="noopener noreferrer"
									class="text-[var(--accent)] hover:underline"
								>
									Profile ↗
								</a>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<!-- Owner Manual Notes -->
	<form
		method="POST"
		action="{actionPrefix}?/updateNotes"
		{@attach enhance(handleActionResult('Personal notes saved.'))}
		class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
	>
		<input type="hidden" name="jobId" value={job.id} />
		<input type="hidden" name="version" value={job.version} />
		<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
			<label
				for="manual-notes-{job.id}"
				class="text-[13.5px] font-semibold text-[var(--text-primary)]"
			>
				Personal notes
			</label>
			<StatusBadge tone="neutral">Owner-only · Sync never overwrites</StatusBadge>
		</div>
		<Textarea
			id="manual-notes-{job.id}"
			name="manualNotes"
			rows={3}
			value={job.manualNotes ?? ''}
			placeholder="Record research nuances, referral paths, or tailoring reminders..."
		/>
		<div class="mt-2.5 flex justify-end">
			<Button type="submit" variant="secondary" size="sm">Save notes</Button>
		</div>
	</form>

	<!-- Audit History Timeline -->
	{#if detail.auditEntries.length > 0}
		<div
			class="rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)]"
		>
			<h3 class="text-[13.5px] font-semibold text-[var(--text-primary)]">Role activity history</h3>
			<div
				class="relative mt-3 space-y-3 pl-4 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-[var(--border-hairline)]"
			>
				{#each detail.auditEntries.slice(0, 8) as entry (entry.id)}
					<div class="relative flex items-start justify-between gap-2 text-[12px]">
						<span
							aria-hidden="true"
							class="absolute top-1.5 -left-[15px] size-2 rounded-full border-2 border-[var(--accent)] bg-[var(--bg-raised)]"
						></span>
						<div class="min-w-0">
							<span class="font-medium text-[var(--text-primary)]">{entry.action}</span>
							<span class="ml-1.5 font-mono text-[11px] text-[var(--accent)]">
								({entry.actorType})
							</span>
						</div>
						<span class="shrink-0 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
							{entry.createdAt.slice(0, 16).replace('T', ' ')}
						</span>
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

<!-- Verify / Edit Role Dialog -->
<Dialog
	bind:open={editModalOpen}
	title="Verify &amp; update opportunity"
	description="Updating visa, source verification, or posting metadata automatically recalculates rubric fit and promotes verified leads from Verify first to Ready."
	maxWidth="md:max-w-xl"
>
	<form
		method="POST"
		action="{actionPrefix}?/updateDetails"
		{@attach enhance(() => {
			submitting = true;
			panelError = null;
			return async ({ update, result }) => {
				submitting = false;
				if (result.type === 'failure') {
					const errData = result.data as { error?: string } | undefined;
					panelError = errData?.error ?? 'Failed to update opportunity.';
				} else if (result.type === 'success') {
					panelNotice = 'Role details updated and rescored.';
					editModalOpen = false;
				}
				await update({ navigate: false });
			};
		})}
		class="space-y-3.5"
	>
		<input type="hidden" name="jobId" value={job.id} />
		<input type="hidden" name="version" value={job.version} />

		<div>
			<label
				for="edit-title-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Role title
			</label>
			<Input id="edit-title-{job.id}" name="title" required defaultValue={job.title} />
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
			<div>
				<label
					for="edit-country-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Country
				</label>
				<Input id="edit-country-{job.id}" name="country" required defaultValue={job.country} />
			</div>
			<div>
				<label
					for="edit-city-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					City
				</label>
				<Input id="edit-city-{job.id}" name="city" defaultValue={job.city ?? ''} />
			</div>
			<div>
				<label
					for="edit-mode-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Work mode
				</label>
				<Select
					id="edit-mode-{job.id}"
					name="workMode"
					bind:value={editWorkMode}
					options={workModeOptions}
				/>
			</div>
		</div>

		<div>
			<label
				for="edit-url-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Official posting URL
			</label>
			<Input
				id="edit-url-{job.id}"
				name="officialUrl"
				type="url"
				defaultValue={job.officialUrl ?? ''}
			/>
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="edit-visa-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Visa status
				</label>
				<Select
					id="edit-visa-{job.id}"
					name="visaCategory"
					bind:value={editVisaCategory}
					options={visaOptions}
				/>
			</div>
			<div>
				<label
					for="edit-tier-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Verification tier
				</label>
				<Select
					id="edit-tier-{job.id}"
					name="verificationTier"
					bind:value={editVerificationTier}
					options={tierOptions}
				/>
			</div>
		</div>

		<div>
			<label
				for="edit-visa-ev-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Visa evidence snippet
			</label>
			<Input id="edit-visa-ev-{job.id}" name="visaEvidence" defaultValue={job.visaEvidence ?? ''} />
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="edit-stack-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Technical stack
				</label>
				<Input
					id="edit-stack-{job.id}"
					name="technicalFitText"
					defaultValue={job.technicalFitText ?? ''}
				/>
			</div>
			<div>
				<label
					for="edit-posted-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Posted date
				</label>
				<Input
					id="edit-posted-{job.id}"
					name="postedAt"
					type="date"
					mono
					defaultValue={job.postedAt ?? ''}
				/>
			</div>
		</div>

		<div>
			<label
				for="edit-gaps-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Gaps / what to confirm
			</label>
			<Textarea
				id="edit-gaps-{job.id}"
				name="gapsToConfirm"
				rows={2}
				defaultValue={job.gapsToConfirm ?? ''}
			/>
		</div>

		<div class="flex justify-end gap-2 pt-2">
			<Button variant="ghost" onclick={() => (editModalOpen = false)}>Cancel</Button>
			<Button type="submit" variant="primary" pending={submitting}>Save &amp; rescore</Button>
		</div>
	</form>
</Dialog>

<!-- Mark as Applied Dialog -->
<Dialog
	bind:open={applyModalOpen}
	title="Mark as applied"
	description="This records that you already submitted your application externally on {company.name}'s official portal. Proofline never auto-applies."
>
	<form
		method="POST"
		action="{actionPrefix}?/markApplied"
		{@attach enhance(() => {
			submitting = true;
			panelError = null;
			return async ({ update, result }) => {
				submitting = false;
				if (result.type === 'failure') {
					const errData = result.data as { error?: string } | undefined;
					panelError = errData?.error ?? 'Could not record application.';
				} else if (result.type === 'success') {
					panelNotice = 'Application recorded and follow-up scheduled.';
					applyModalOpen = false;
				}
				await update({ navigate: false });
			};
		})}
		class="space-y-4"
	>
		<input type="hidden" name="jobId" value={job.id} />
		<input type="hidden" name="version" value={job.version} />

		<div
			class="rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-subtle)]/70 p-3"
		>
			<Checkbox
				id="confirm-submit-{job.id}"
				name="actuallySubmitted"
				value="true"
				ariaRequired={true}
				bind:checked={confirmedSubmit}
			>
				I confirm I personally submitted the application on the external portal (this does not send
				anything externally).
			</Checkbox>
		</div>

		<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
			<div>
				<label
					for="applied-date-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Submitted date
				</label>
				<Input
					id="applied-date-{job.id}"
					name="appliedDate"
					type="date"
					mono
					defaultValue={todayIso}
					disabled={unknownDate}
				/>
				<div class="mt-2">
					<Checkbox
						id="unknown-date-{job.id}"
						name="appliedDateUnknown"
						value="true"
						bind:checked={unknownDate}
						label="Exact submission date unknown"
					/>
				</div>
			</div>

			<div>
				<label
					for="follow-up-days-{job.id}"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Schedule follow-up (days)
				</label>
				<Input
					id="follow-up-days-{job.id}"
					name="followUpDays"
					type="number"
					min="1"
					max="60"
					mono
					defaultValue="5"
				/>
			</div>
		</div>

		<div>
			<label
				for="resume-ver-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Resume version used
			</label>
			<Input
				id="resume-ver-{job.id}"
				name="resumeVersion"
				mono
				defaultValue={defaultResumeVersion}
			/>
		</div>

		<div>
			<label
				for="apply-notes-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Submission notes (optional)
			</label>
			<Textarea
				id="apply-notes-{job.id}"
				name="notes"
				rows={2}
				placeholder="Portal confirmation ID, tailored highlights, referral contact..."
			/>
		</div>

		<div class="flex justify-end gap-2 pt-2">
			<Button variant="ghost" onclick={() => (applyModalOpen = false)}>Cancel</Button>
			<Button type="submit" variant="primary" disabled={!confirmedSubmit} pending={submitting}>
				Record application
			</Button>
		</div>
	</form>
</Dialog>

<!-- Archive Dialog -->
<Dialog
	bind:open={archiveModalOpen}
	title="Archive opportunity"
	description="Archiving removes this role from active queues while preserving all verification history."
>
	<form
		method="POST"
		action="{actionPrefix}?/archive"
		{@attach enhance(() => {
			panelError = null;
			return async ({ update, result }) => {
				if (result.type === 'failure') {
					const errData = result.data as { error?: string } | undefined;
					panelError = errData?.error ?? 'Could not archive role.';
				} else if (result.type === 'success') {
					panelNotice = 'Role archived.';
					archiveModalOpen = false;
				}
				await update({ navigate: false });
			};
		})}
		class="space-y-4"
	>
		<input type="hidden" name="jobId" value={job.id} />
		<input type="hidden" name="version" value={job.version} />
		<div>
			<label
				for="archive-reason-{job.id}"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Archive reason
			</label>
			<Input
				id="archive-reason-{job.id}"
				name="reason"
				required
				placeholder="e.g. Listing closed on official portal / no visa sponsorship"
			/>
		</div>
		<div class="flex justify-end gap-2 pt-2">
			<Button variant="ghost" onclick={() => (archiveModalOpen = false)}>Cancel</Button>
			<Button type="submit" variant="danger">Archive role</Button>
		</div>
	</form>
</Dialog>
