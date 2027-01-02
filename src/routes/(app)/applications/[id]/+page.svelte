<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		ArrowLeft,
		ArrowRight,
		Calendar,
		Check,
		ExternalLink,
		Plus,
		Users
	} from '@lucide/svelte';
	import {
		Button,
		Dialog,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import { applicationTone, stageLabel } from '#lib/components/domain/status-meta';
	import { computeOfferCashTotal } from '#lib/utils/offers';
	import { safeExternalHref } from '#lib/utils/url';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let interviewModalOpen = $state(false);
	let offerModalOpen = $state(false);
	let followUpModalOpen = $state(false);

	const ALLOWED_TRANSITIONS: Record<string, string[]> = {
		saved: ['applied', 'withdrawn'],
		applied: ['screening', 'assessment', 'interview', 'rejected', 'withdrawn', 'closed'],
		screening: ['assessment', 'interview', 'offer', 'rejected', 'withdrawn'],
		assessment: ['interview', 'offer', 'rejected', 'withdrawn'],
		interview: ['offer', 'rejected', 'withdrawn'],
		offer: ['accepted', 'rejected', 'withdrawn'],
		accepted: [],
		rejected: [],
		withdrawn: [],
		closed: []
	};

	const ALL_STATUS_LABELS: Record<string, string> = {
		saved: 'Saved Draft',
		applied: 'Applied',
		screening: 'Screening',
		assessment: 'Assessment',
		interview: 'Interview',
		offer: 'Offer',
		accepted: 'Accepted',
		rejected: 'Rejected',
		withdrawn: 'Withdrawn',
		closed: 'Closed'
	};

	const eventTypeOptions: SelectOption[] = [
		{ value: 'note', label: 'Note' },
		{ value: 'reply', label: 'Recruiter Reply' },
		{ value: 'follow_up_sent', label: 'Follow-up Sent' },
		{ value: 'submission_check', label: 'Submission Check' }
	];

	const interviewFormatOptions: SelectOption[] = [
		{ value: 'video', label: 'Video Call' },
		{ value: 'phone', label: 'Phone Call' },
		{ value: 'onsite', label: 'Onsite' },
		{ value: 'take_home', label: 'Take-home Assessment' },
		{ value: 'async', label: 'Async Recording' }
	];

	const interviewStatusOptions: SelectOption[] = [
		{ value: 'scheduled', label: 'Scheduled' },
		{ value: 'completed', label: 'Completed' },
		{ value: 'cancelled', label: 'Cancelled' }
	];

	const offerStatusOptions: SelectOption[] = [
		{ value: 'pending', label: 'Pending Review' },
		{ value: 'negotiating', label: 'Negotiating' },
		{ value: 'accepted', label: 'Accepted' },
		{ value: 'declined', label: 'Declined' },
		{ value: 'expired', label: 'Expired' }
	];

	const app = $derived(data.detail.application);
	const allowedNext = $derived(ALLOWED_TRANSITIONS[app.status] ?? []);
	const nextStageOptions = $derived<SelectOption[]>(
		allowedNext.map((st) => ({ value: st, label: ALL_STATUS_LABELS[st] ?? stageLabel(st) }))
	);

	// Controlled Select states
	let selectedNextStage = $derived(allowedNext[0] ?? '');
	let selectedEventType = $state('note');
	let newInterviewFormat = $state('video');
	let newOfferStatus = $state('pending');

	function formatDualTimezone(utcIso: string) {
		try {
			return new Intl.DateTimeFormat('en-GB', {
				timeZone: data.timezone,
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(utcIso));
		} catch {
			return utcIso;
		}
	}

	function formatEventTimestamp(iso: string) {
		try {
			return new Intl.DateTimeFormat('en-GB', {
				timeZone: data.timezone,
				dateStyle: 'medium',
				timeStyle: 'short'
			}).format(new Date(iso));
		} catch {
			return iso.slice(0, 16);
		}
	}

	function computeDurationMinutes(startIso: string, endIso: string | null): number {
		if (!endIso) return 45;
		const diff = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000);
		return diff > 0 ? diff : 45;
	}
</script>

<svelte:head>
	<title>{app.companyNameSnapshot} — {app.roleTitleSnapshot} — Proofline</title>
</svelte:head>

<div class="space-y-5">
	<div>
		<a
			href="/applications"
			class="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
		>
			<ArrowLeft class="size-3.5" />
			<span>Back to Applications</span>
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

	<!-- Application Hero Header -->
	<div
		class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5 shadow-[var(--shadow-sm)]"
	>
		<div class="flex flex-wrap items-start justify-between gap-4">
			<div class="min-w-0 flex-1">
				<div class="flex flex-wrap items-center gap-2">
					<h1 class="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
						{app.companyNameSnapshot} — {app.roleTitleSnapshot}
					</h1>
					<StatusBadge dot tone={applicationTone(app.status)}>
						{stageLabel(app.status)}
					</StatusBadge>
					{#if app.attemptNumber > 1}
						<StatusBadge>Attempt #{app.attemptNumber}</StatusBadge>
					{/if}
				</div>

				<div
					class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--text-secondary)]"
				>
					<span>
						{app.countrySnapshot ?? 'INTL'} · {app.locationSnapshot ?? 'Location unlisted'} ·
						{app.workMode}
					</span>
					<span>·</span>
					<span class="font-mono tabular-nums">Applied {app.appliedDate ?? 'Draft only'}</span>
					{#if app.resumeVersion}
						<span>·</span>
						<span class="font-mono">Resume {app.resumeVersion}</span>
					{/if}
				</div>

				{#if app.visaSponsorshipText}
					<div class="mt-2.5 text-[12.5px] text-[var(--text-secondary)]">
						<span class="font-medium text-[var(--text-primary)]">Visa notes:</span>
						{app.visaSponsorshipText}
					</div>
				{/if}
			</div>

			<div class="flex flex-wrap items-center gap-2">
				{#if safeExternalHref(app.applicationUrl)}
					<a
						href={safeExternalHref(app.applicationUrl) ?? undefined}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] md:h-9 md:text-[12.5px]"
					>
						<span>Open portal</span>
						<ExternalLink class="size-3.5 text-[var(--text-muted)]" />
					</a>
				{/if}
				{#if data.detail.job}
					<a
						href={`/opportunities/${data.detail.job.id}`}
						class="inline-flex h-10 items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] md:h-9 md:text-[12.5px]"
					>
						Linked opportunity
					</a>
				{/if}
			</div>
		</div>
	</div>

	<div class="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
		<!-- LEFT COLUMN: Stage Transition, Timeline, Notes -->
		<div class="space-y-5">
			<!-- Stage Transition Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div class="border-b border-[var(--border-hairline)] px-4 py-3">
					<h2 class="text-[13.5px] font-semibold">Stage Transition</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">
						Evidence is required before recording any employer stage advancement.
					</p>
				</div>
				<div class="p-4">
					{#if allowedNext.length === 0}
						<div
							class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12.5px] text-[var(--text-secondary)]"
						>
							This application is in a terminal stage (<strong>{stageLabel(app.status)}</strong>).
							You can still append timeline notes or manage follow-up tasks below.
						</div>
					{:else}
						<form method="POST" action="?/updateStatus" {@attach enhance()} class="space-y-3">
							<input type="hidden" name="version" value={app.version} />
							<div class="grid gap-3 sm:grid-cols-2">
								<div>
									<label
										for="next-status"
										class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
									>
										Next stage *
									</label>
									<Select
										id="next-status"
										name="status"
										bind:value={selectedNextStage}
										options={nextStageOptions}
									/>
								</div>
								<div>
									<label
										for="status-observed-at"
										class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
									>
										Optional date / time (ISO)
									</label>
									<Input
										id="status-observed-at"
										name="observedAt"
										placeholder="Leave blank for now"
										mono
									/>
								</div>
							</div>

							<div>
								<label
									for="status-evidence"
									class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
								>
									Evidence / source *
								</label>
								<Input
									id="status-evidence"
									name="evidence"
									required
									placeholder="e.g., Recruiter email from Jane on May 18 scheduling tech screen"
								/>
							</div>

							<div>
								<label
									for="status-note"
									class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
								>
									Additional note
								</label>
								<Input
									id="status-note"
									name="note"
									placeholder="Optional context to append to the timeline"
								/>
							</div>

							<div class="flex justify-end">
								<Button type="submit" variant="primary" size="md">Update stage</Button>
							</div>
						</form>
					{/if}
				</div>
			</section>

			<!-- Immutable Application Timeline -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<h2 class="text-[13.5px] font-semibold">Application Timeline</h2>
					<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
						{data.detail.events.length} events
					</span>
				</div>

				<div class="p-4">
					{#if data.detail.events.length === 0}
						<EmptyState
							title="No timeline events recorded"
							description="Transitions, submissions, and manual notes appear chronologically here."
						/>
					{:else}
						<ol
							class="relative space-y-4 pl-5 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-[var(--border-hairline)]"
						>
							{#each data.detail.events as ev (ev.id)}
								<li class="relative">
									<span
										aria-hidden="true"
										class="absolute top-1 -left-5 size-[9px] rounded-full border-2 border-[var(--accent)] bg-[var(--bg-raised)]"
									></span>
									<div class="flex flex-wrap items-center justify-between gap-2">
										<div class="flex flex-wrap items-center gap-1.5">
											<span class="text-[12.5px] font-semibold text-[var(--text-primary)]">
												{#if ev.priorStatus && ev.newStatus}
													<span>{stageLabel(ev.priorStatus)}</span>
													<ArrowRight
														class="mx-1 inline size-3 text-[var(--text-muted)]"
														aria-hidden="true"
													/>
													<span>{stageLabel(ev.newStatus)}</span>
												{:else}
													{stageLabel(ev.eventType)}
												{/if}
											</span>
											<StatusBadge>{ev.sourceType}</StatusBadge>
										</div>
										<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
											{formatEventTimestamp(ev.happenedAt)}
										</span>
									</div>
									<p class="mt-1 text-[12.5px] text-[var(--text-secondary)]">{ev.note}</p>
								</li>
							{/each}
						</ol>
					{/if}

					<!-- Append Event Note Form -->
					<form
						method="POST"
						action="?/addEvent"
						{@attach enhance()}
						class="mt-5 space-y-2.5 border-t border-[var(--border-hairline)] pt-4"
					>
						<div class="text-[12px] font-semibold text-[var(--text-primary)]">
							Log timeline event
						</div>
						<div class="grid gap-2.5 sm:grid-cols-[180px_minmax(0,1fr)]">
							<Select
								ariaLabel="Timeline event type"
								name="eventType"
								bind:value={selectedEventType}
								options={eventTypeOptions}
								size="sm"
							/>
							<Input
								name="note"
								required
								size="sm"
								aria-label="Timeline event note"
								placeholder="Summary of reply, recruiter update, or follow-up..."
							/>
						</div>
						<div class="flex justify-end">
							<Button type="submit" variant="secondary" size="sm">Append to timeline</Button>
						</div>
					</form>
				</div>
			</section>

			<!-- Notes Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<h2 class="text-[13.5px] font-semibold">Application Notes</h2>
					{#if form?.savedNotes}
						<span class="text-[12px] font-medium text-[var(--status-positive-fg)]">Saved</span>
					{/if}
				</div>
				<form method="POST" action="?/updateNotes" {@attach enhance()} class="space-y-3 p-4">
					<input type="hidden" name="version" value={app.version} />
					<Textarea
						name="notes"
						rows={4}
						aria-label="Application tailoring and interview debrief notes"
						defaultValue={app.notes ?? ''}
						placeholder="Submission confirmation numbers, tailored highlights, interview debrief notes..."
					/>
					<div class="flex justify-end">
						<Button type="submit" variant="secondary" size="sm">Save notes</Button>
					</div>
				</form>
			</section>
		</div>

		<!-- RIGHT COLUMN: Interviews, Offers, Follow-ups, Contacts -->
		<div class="space-y-5">
			<!-- Interviews Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div class="flex items-center gap-2">
						<Calendar class="size-4 text-[var(--text-muted)]" />
						<h2 class="text-[13.5px] font-semibold">Interviews</h2>
					</div>
					<Button variant="secondary" size="sm" onclick={() => (interviewModalOpen = true)}>
						<Plus class="size-3.5" />
						<span>Schedule</span>
					</Button>
				</div>

				<div class="p-4">
					{#if data.detail.interviews.length === 0}
						<p class="text-[12.5px] text-[var(--text-muted)]">
							No interview rounds scheduled yet. Recording an interview automatically prepares a
							task reminder.
						</p>
					{:else}
						<div class="space-y-3">
							{#each data.detail.interviews as iv (iv.id)}
								<div
									class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3"
								>
									<div class="flex items-start justify-between gap-2">
										<div>
											<div class="text-[13px] font-semibold text-[var(--text-primary)]">
												{iv.roundLabel}
											</div>
											<div class="text-[11.5px] text-[var(--text-muted)]">
												{iv.format} · {computeDurationMinutes(iv.scheduledAtUtc, iv.endAtUtc)} min
												{#if iv.interviewerName}
													· {iv.interviewerName}
												{/if}
											</div>
										</div>
										<StatusBadge
											dot
											tone={
												iv.status === 'scheduled'
													? 'brand'
													: iv.status === 'completed'
														? 'positive'
														: 'neutral'
											}
										>
											{stageLabel(iv.status)}
										</StatusBadge>
									</div>

									<div class="mt-2 font-mono text-[11.5px] text-[var(--text-primary)]">
										{formatDualTimezone(iv.scheduledAtUtc)} ({data.timezone})
									</div>
									<div class="text-[11px] text-[var(--text-muted)]">
										Original: {iv.originalDateTimeText}
									</div>

									{#if safeExternalHref(iv.meetingUrl)}
										<a
											href={safeExternalHref(iv.meetingUrl) ?? undefined}
											target="_blank"
											rel="noopener noreferrer"
											class="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
										>
											<span>Join meeting link</span>
											<ExternalLink class="size-3" />
										</a>
									{/if}

									{#if iv.prepNotes}
										<p class="mt-2 text-[12px] text-[var(--text-secondary)]">
											Prep: {iv.prepNotes}
										</p>
									{/if}

									<form
										method="POST"
										action="?/updateInterview"
										{@attach enhance()}
										class="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-2.5"
									>
										<input type="hidden" name="interviewId" value={iv.id} />
										<input type="hidden" name="version" value={iv.version} />
										<div class="flex items-center gap-1.5">
											<Select
												size="sm"
												name="status"
												ariaLabel="Interview status for {iv.roundLabel}"
												defaultValue={iv.status}
												options={interviewStatusOptions}
											/>
											<Button type="submit" variant="secondary" size="sm">Update</Button>
										</div>
										<Input
											size="sm"
											name="feedbackNotes"
											aria-label="Interview debrief notes for {iv.roundLabel}"
											defaultValue={iv.feedbackNotes ?? ''}
											placeholder="Feedback / debrief notes..."
										/>
									</form>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</section>

			<!-- Written Offers Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<h2 class="text-[13.5px] font-semibold">Written Offers</h2>
					<Button variant="secondary" size="sm" onclick={() => (offerModalOpen = true)}>
						<Plus class="size-3.5" />
						<span>Record offer</span>
					</Button>
				</div>

				<div class="p-4">
					{#if data.detail.offers.length === 0}
						<p class="text-[12.5px] text-[var(--text-muted)]">
							No written offer recorded for this application yet.
						</p>
					{:else}
						<div class="space-y-3">
							{#each data.detail.offers as offer (offer.id)}
								{const totalCash = $derived(computeOfferCashTotal(offer))}
								<div
									class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3"
								>
									<div class="flex items-start justify-between gap-2">
										<div>
											<div
												class="font-mono text-[15px] font-semibold text-[var(--text-primary)] tabular-nums"
											>
												{offer.currency}
												{offer.annualBase !== null ? offer.annualBase.toLocaleString() : '—'}
												<span class="font-sans text-[11.5px] font-normal text-[var(--text-muted)]">
													/ yr base
												</span>
											</div>
											{#if totalCash !== null && (offer.annualBonus || offer.otherCash)}
												<div
													class="mt-0.5 font-mono text-[12px] font-medium text-[var(--text-primary)] tabular-nums"
												>
													Total cash: {offer.currency} {totalCash.toLocaleString()}
												</div>
											{/if}
											{#if offer.annualBonus || offer.equityText}
												<div class="mt-0.5 text-[12px] text-[var(--text-secondary)]">
													{#if offer.annualBonus}
														Bonus: {offer.currency} {offer.annualBonus.toLocaleString()}
													{/if}
													{#if offer.annualBonus && offer.equityText}·{/if}
													{#if offer.equityText}
														Equity: {offer.equityText}
													{/if}
												</div>
											{/if}
											{#if offer.decisionDeadline}
												<div class="mt-0.5 font-mono text-[11px] text-[var(--status-warning-fg)]">
													Decision deadline: {offer.decisionDeadline}
												</div>
											{/if}
										</div>
										<StatusBadge
											dot
											tone={
												offer.status === 'accepted'
													? 'positive'
													: offer.status === 'declined' || offer.status === 'expired'
														? 'neutral'
														: 'brand'
											}
										>
											{stageLabel(offer.status)}
										</StatusBadge>
									</div>

									{#if offer.relocationSupport || offer.visaSupport}
										<div class="mt-2 text-[12px] text-[var(--text-secondary)]">
											{offer.visaSupport ?? ''}
											{#if offer.visaSupport && offer.relocationSupport}·{/if}
											{offer.relocationSupport ?? ''}
										</div>
									{/if}

									<form
										method="POST"
										action="?/updateOfferStatus"
										{@attach enhance()}
										class="mt-3 flex items-center gap-1.5 border-t border-[var(--border-hairline)] pt-2.5"
									>
										<input type="hidden" name="offerId" value={offer.id} />
										<input type="hidden" name="version" value={offer.version} />
										<Select
											size="sm"
											name="status"
											ariaLabel="Offer decision status"
											defaultValue={offer.status}
											options={offerStatusOptions}
										/>
										<Button type="submit" variant="secondary" size="sm">Update</Button>
									</form>
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</section>

			<!-- Follow-up Tasks Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<h2 class="text-[13.5px] font-semibold">Follow-ups & Tasks</h2>
					<Button variant="secondary" size="sm" onclick={() => (followUpModalOpen = true)}>
						<Plus class="size-3.5" />
						<span>Follow-up</span>
					</Button>
				</div>

				{#if data.detail.tasks.length === 0}
					<div class="p-4 text-[12.5px] text-[var(--text-muted)]">
						No linked follow-up tasks on this application.
					</div>
				{:else}
					<ul class="divide-y divide-[var(--border-hairline)]">
						{#each data.detail.tasks as task (task.id)}
							<li class="flex items-start gap-2.5 px-4 py-2.5">
								<form method="POST" action="?/toggleFollowUp" {@attach enhance()} class="pt-0.5">
									<input type="hidden" name="taskId" value={task.id} />
									<input type="hidden" name="currentStatus" value={task.status} />
									<input type="hidden" name="version" value={task.version} />
									<button
										type="submit"
										aria-label="Toggle {task.title}"
										class={[
											'flex size-5 items-center justify-center rounded-full border transition-colors',
											task.status === 'done'
												? 'border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)]'
												: 'border-[var(--border-strong)] bg-[var(--bg-raised)] text-transparent hover:border-[var(--text-primary)]'
										]}
									>
										<Check class="size-3" />
									</button>
								</form>
								<div class="min-w-0 flex-1">
									<div
										class={[
											'text-[12.5px] font-medium',
											task.status === 'done'
												? 'text-[var(--text-muted)] line-through'
												: 'text-[var(--text-primary)]'
										]}
									>
										{task.title}
									</div>
									<div class="text-[11px] text-[var(--text-muted)]">
										{task.dueDate ?? 'Unscheduled'} · {stageLabel(task.status)}
									</div>
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<!-- Linked Contacts Card -->
			<section
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
			>
				<div
					class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3"
				>
					<div class="flex items-center gap-2">
						<Users class="size-4 text-[var(--text-muted)]" />
						<h2 class="text-[13.5px] font-semibold">Contacts</h2>
					</div>
					<a
						href="/contacts"
						class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent)] hover:underline"
					>
						<span>Directory</span>
						<ArrowRight class="size-3.5" aria-hidden="true" />
					</a>
				</div>
				<div class="p-4">
					{#if data.detail.contacts.length === 0}
						<p class="text-[12.5px] text-[var(--text-muted)]">
							No company contacts saved for {app.companyNameSnapshot} yet.
						</p>
					{:else}
						<ul class="space-y-2.5">
							{#each data.detail.contacts as contact (contact.id)}
								<li class="flex items-center justify-between gap-2 text-[12.5px]">
									<div class="min-w-0">
										<div class="truncate font-medium text-[var(--text-primary)]">
											{contact.name}
										</div>
										<div class="truncate text-[11.5px] text-[var(--text-muted)]">
											{contact.roleTitle ?? 'Contact'}
											{#if contact.publicWorkEmail}
												· <span class="font-mono">{contact.publicWorkEmail}</span>
											{/if}
										</div>
									</div>
									<StatusBadge tone={contact.isVerified ? 'positive' : 'warning'}>
										{contact.isVerified ? 'Verified' : 'Unverified'}
									</StatusBadge>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</section>
		</div>
	</div>
</div>

<!-- Add Interview Dialog -->
<Dialog
	bind:open={interviewModalOpen}
	title="Schedule interview"
	description="Times are converted from the employer timezone into {data.timezone}."
>
	<form
		id="add-interview-form"
		method="POST"
		action="?/addInterview"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') interviewModalOpen = false;
			};
		})}
		class="space-y-3"
	>
		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="iv-round"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Round label *
				</label>
				<Input id="iv-round" name="roundLabel" required placeholder="Technical Screen Round 1" />
			</div>
			<div>
				<label
					for="iv-format"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Format
				</label>
				<Select
					id="iv-format"
					name="format"
					bind:value={newInterviewFormat}
					options={interviewFormatOptions}
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="iv-date"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Date *
				</label>
				<Input
					id="iv-date"
					name="scheduledDate"
					type="date"
					required
					defaultValue={data.todayIso}
					mono
				/>
			</div>
			<div>
				<label
					for="iv-time"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Local time *
				</label>
				<Input id="iv-time" name="scheduledTime" type="time" required defaultValue="14:00" mono />
			</div>
			<div>
				<label for="iv-tz" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
					Slot timezone *
				</label>
				<Input
					id="iv-tz"
					name="originalTimezone"
					required
					defaultValue={data.timezone}
					placeholder="Europe/Berlin"
					mono
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="iv-duration"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Duration (min)
				</label>
				<Input id="iv-duration" name="durationMinutes" type="number" defaultValue="45" mono />
			</div>
			<div>
				<label
					for="iv-person"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Interviewer name
				</label>
				<Input id="iv-person" name="interviewerName" placeholder="Optional" />
			</div>
			<div>
				<label
					for="iv-role"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Interviewer role
				</label>
				<Input id="iv-role" name="interviewerRole" placeholder="Engineering Manager" />
			</div>
		</div>

		<div>
			<label for="iv-url" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Meeting link
			</label>
			<Input id="iv-url" name="meetingUrl" type="url" placeholder="https://meet..." />
		</div>

		<div>
			<label for="iv-prep" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Preparation notes
			</label>
			<Textarea
				id="iv-prep"
				name="prepNotes"
				rows={2}
				placeholder="Topics, portfolio projects, system design prep..."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (interviewModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="add-interview-form" variant="primary">Save interview</Button>
	{/snippet}
</Dialog>

<!-- Record Offer Dialog -->
<Dialog
	bind:open={offerModalOpen}
	title="Record written offer"
	description="Store base salary, equity, visa package, and decision deadline."
>
	<form
		id="add-offer-form"
		method="POST"
		action="?/addOffer"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') offerModalOpen = false;
			};
		})}
		class="space-y-3"
	>
		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="of-date"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Offer date *
				</label>
				<Input
					id="of-date"
					name="offerDate"
					type="date"
					required
					defaultValue={data.todayIso}
					mono
				/>
			</div>
			<div>
				<label
					for="of-deadline"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Decision deadline
				</label>
				<Input id="of-deadline" name="decisionDeadline" type="date" mono />
			</div>
			<div>
				<label
					for="of-status"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Status
				</label>
				<Select
					id="of-status"
					name="status"
					bind:value={newOfferStatus}
					options={offerStatusOptions}
				/>
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-3">
			<div>
				<label
					for="of-currency"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Currency *
				</label>
				<Input id="of-currency" name="currency" required defaultValue="EUR" mono />
			</div>
			<div>
				<label
					for="of-base"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Annual base *
				</label>
				<Input id="of-base" name="annualBase" type="number" required placeholder="95000" mono />
			</div>
			<div>
				<label
					for="of-bonus"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Annual bonus
				</label>
				<Input id="of-bonus" name="annualBonus" type="number" placeholder="10000" mono />
			</div>
		</div>

		<div class="grid gap-3 sm:grid-cols-2">
			<div>
				<label
					for="of-equity"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Equity grant
				</label>
				<Input id="of-equity" name="equityText" placeholder="e.g., 40k RSU over 4 yrs" />
			</div>
			<div>
				<label
					for="of-visa"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Visa / relocation terms
				</label>
				<Input id="of-visa" name="visaSupport" placeholder="Blue Card sponsorship + EUR 4k move" />
			</div>
		</div>

		<div>
			<label for="of-notes" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Notes
			</label>
			<Textarea
				id="of-notes"
				name="notes"
				rows={2}
				placeholder="Negotiation anchors or benefits summary..."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (offerModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="add-offer-form" variant="primary">Save offer</Button>
	{/snippet}
</Dialog>

<!-- Add Follow-Up Task Dialog -->
<Dialog
	bind:open={followUpModalOpen}
	title="Schedule follow-up task"
	description="Add a follow-up reminder linked directly to this application."
>
	<form
		id="add-followup-form"
		method="POST"
		action="?/addFollowUp"
		{@attach enhance(() => {
			return async ({ result, update }) => {
				await update();
				if (result.type === 'success') followUpModalOpen = false;
			};
		})}
		class="space-y-3"
	>
		<div>
			<label for="fu-title" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Title *
			</label>
			<Input
				id="fu-title"
				name="title"
				required
				defaultValue="Follow up with {app.companyNameSnapshot}"
			/>
		</div>
		<div>
			<label for="fu-due" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
				Due date
			</label>
			<Input id="fu-due" name="dueDate" type="date" defaultValue={data.todayIso} mono />
		</div>
		<div>
			<label
				for="fu-reason"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Reason *
			</label>
			<Input
				id="fu-reason"
				name="reason"
				required
				defaultValue="Polite follow-up check after submission or interview round."
			/>
		</div>
	</form>

	{#snippet footer()}
		<Button type="button" variant="secondary" onclick={() => (followUpModalOpen = false)}>
			Cancel
		</Button>
		<Button type="submit" form="add-followup-form" variant="primary">Add follow-up</Button>
	{/snippet}
</Dialog>
