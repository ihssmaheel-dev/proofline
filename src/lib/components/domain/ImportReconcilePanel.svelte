<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { BookOpenCheck, CheckCircle2, FileSpreadsheet, Upload } from '@lucide/svelte';
	import {
		Button,
		Checkbox,
		DataTable,
		EmptyState,
		FileInput,
		Input,
		StatusBadge
	} from '#lib/components/ui';
	import { stageLabel } from '#lib/components/domain/status-meta';
	import type { ImportDryRunReport } from '#lib/server/imports/engine';

	interface ImportRunRow {
		id: string;
		sourceName: string;
		sourceFormat: string;
		status: string;
		createdCount: number;
		updatedCount: number;
		unchangedCount: number;
		conflictCount: number;
		createdAt: string;
		report: ImportDryRunReport | null;
	}

	interface PendingReviewItem {
		id: string;
		itemType: string;
		entityId: string | null;
		reason: string;
		status: string;
		resolutionNote: string | null;
	}

	let {
		runs,
		pendingReview,
		form
	}: {
		runs: readonly ImportRunRow[];
		pendingReview: readonly PendingReviewItem[];
		form?: {
			error?: string;
			commitResult?: {
				outcomes?: { created: number; updated: number };
			};
		} | null;
	} = $props();

	let confirmedByRunId = $state<Record<string, boolean>>({});

	function setRunConfirmed(runId: string, next: boolean) {
		confirmedByRunId = { ...confirmedByRunId, [runId]: next };
	}

	let dryRunRuns = $derived(runs.filter((r) => r.status === 'dry_run'));

	interface PrepPreviewItemChange {
		stableId: string;
		category: string;
		title: string;
		currentVersion: number;
		nextVersion: number;
		preservesAttemptHistory: boolean;
	}

	interface PrepPreviewResult {
		previewId: string;
		expiresAt: string;
		sourceName: string;
		checksum: string;
		totalItems: number;
		countsByCategory: Record<string, number>;
		createdCount: number;
		updatedCount: number;
		unchangedCount: number;
		changedItems: PrepPreviewItemChange[];
	}

	interface PrepCommitResult {
		alreadyCommitted: boolean;
		totalItems?: number;
		createdCount?: number;
		updatedCount?: number;
		unchangedCount?: number;
	}

	interface PrepBankSummary {
		totalItems: number;
		archivedItems: number;
		uniqueItemsPracticed: number;
		needsReviewCount: number;
	}

	let prepBankSummary = $state<PrepBankSummary | null>(null);
	let prepPreview = $state<PrepPreviewResult | null>(null);
	let prepCommitResult = $state<PrepCommitResult | null>(null);
	let prepError = $state<string | null>(null);
	let prepBusy = $state(false);
	let prepBackupConfirmed = $state(false);

	async function loadPrepBankSummary() {
		try {
			const res = await fetch('/settings/import/prep');
			if (res.ok) {
				const body = (await res.json()) as { summary?: PrepBankSummary };
				prepBankSummary = body.summary ?? null;
			}
		} catch {
			// Ignore background fetch error; upload controls remain available
		}
	}

	onMount(() => {
		void loadPrepBankSummary();
	});

	async function handlePrepPreview(event: SubmitEvent) {
		event.preventDefault();
		prepError = null;
		prepCommitResult = null;
		prepBackupConfirmed = false;
		const formEl = event.currentTarget as HTMLFormElement;
		const formData = new FormData(formEl);
		prepBusy = true;
		try {
			const res = await fetch('/settings/import/prep', {
				method: 'POST',
				body: formData
			});
			const body = (await res.json()) as {
				error?: string;
				preview?: PrepPreviewResult;
			};
			if (!res.ok || !body.preview) {
				prepError = body.error ?? 'Failed to preview preparation bank.';
				return;
			}
			prepPreview = body.preview;
		} catch {
			prepError = 'Network error while validating preparation bank JSON.';
		} finally {
			prepBusy = false;
		}
	}

	async function handlePrepCommit() {
		if (!prepPreview || !prepBackupConfirmed) return;
		prepError = null;
		prepBusy = true;
		try {
			const res = await fetch('/settings/import/prep', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					intent: 'commit',
					previewId: prepPreview.previewId,
					checksum: prepPreview.checksum,
					backupConfirmed: true,
					operationId: `prep-ui-${prepPreview.previewId}`
				})
			});
			const body = (await res.json()) as {
				error?: string;
				result?: PrepCommitResult;
				summary?: PrepBankSummary;
			};
			if (!res.ok || !body.result) {
				prepError = body.error ?? 'Failed to commit preparation bank.';
				return;
			}
			prepCommitResult = body.result;
			prepPreview = null;
			prepBackupConfirmed = false;
			if (body.summary) prepBankSummary = body.summary;
			await invalidateAll();
		} catch {
			prepError = 'Network error while committing preparation bank.';
		} finally {
			prepBusy = false;
		}
	}
</script>

<div class="space-y-6">
	{#if form?.commitResult}
		<div
			class="rounded-[var(--radius-control)] border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-positive-fg)]"
		>
			{#if 'outcomes' in form.commitResult && form.commitResult.outcomes}
				Import run committed cleanly. Created {form.commitResult.outcomes.created} rows and updated
				{form.commitResult.outcomes.updated} rows.
			{:else}
				This import run was already committed previously.
			{/if}
		</div>
	{/if}

	<!-- STEP 1: Dry-Run Upload Card -->
	<section
		class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="flex items-center gap-2 border-b border-[var(--border-hairline)] px-4 py-3 md:px-5">
			<FileSpreadsheet class="size-4 text-[var(--text-muted)]" />
			<div>
				<h2 class="text-[14px] font-semibold text-[var(--text-primary)]">
					Safe Import &amp; Reconciliation
				</h2>
				<p class="text-[11.5px] text-[var(--text-muted)]">
					Two-step dry-run diff preview → backup confirmation → transactional commit with formula
					sanitization.
				</p>
			</div>
		</div>

		<form
			method="POST"
			action="/settings?/dryRun&tab=import"
			enctype="multipart/form-data"
			{@attach enhance()}
			class="space-y-4 p-4 md:p-5"
		>
			<div class="grid gap-3.5 md:grid-cols-[minmax(0,1fr)_240px]">
				<div>
					<label
						for="imp-file"
						class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
					>
						Tracker file (.xlsx, .csv, or .json) *
					</label>
					<FileInput id="imp-file" name="file" required accept=".xlsx,.csv,.json" />
				</div>
				<div>
					<label
						for="imp-hint"
						class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
					>
						Sheet / Domain hint (CSV)
					</label>
					<Input id="imp-hint" name="sheetHint" placeholder="e.g., Applications or Opportunities" />
				</div>
			</div>

			<div class="flex justify-end">
				<Button type="submit" variant="primary" size="md">
					<Upload class="size-4" />
					<span>Run dry-run preview</span>
				</Button>
			</div>
		</form>
	</section>

	<!-- Preparation Bank Upload Card -->
	<section
		class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div
			class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-3 md:px-5"
		>
			<div class="flex items-center gap-2">
				<BookOpenCheck class="size-4 text-[var(--accent)]" />
				<div>
					<h2 class="text-[14px] font-semibold text-[var(--text-primary)]">
						Interview &amp; Coding Preparation Bank
					</h2>
					<p class="text-[11.5px] text-[var(--text-muted)]">
						Preview versioned JSON banks by stable ID without duplicating items or overwriting past
						practice history.
					</p>
				</div>
			</div>
			{#if prepBankSummary}
				<div class="flex items-center gap-2">
					<StatusBadge dot tone={prepBankSummary.totalItems > 0 ? 'positive' : 'neutral'}>
						{prepBankSummary.totalItems} active items
					</StatusBadge>
					{#if prepBankSummary.needsReviewCount > 0}
						<StatusBadge tone="warning">{prepBankSummary.needsReviewCount} review due</StatusBadge>
					{/if}
				</div>
			{/if}
		</div>

		<div class="space-y-4 p-4 md:p-5">
			{#if prepError}
				<div
					role="alert"
					class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
				>
					{prepError}
				</div>
			{/if}

			{#if prepCommitResult}
				<div
					class="rounded-[var(--radius-control)] border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-positive-fg)]"
				>
					{#if prepCommitResult.alreadyCommitted}
						This preparation bank preview was already committed previously.
					{:else}
						Preparation bank committed cleanly: +{prepCommitResult.createdCount ?? 0} created, ~{prepCommitResult.updatedCount ??
							0}
						updated, ={prepCommitResult.unchangedCount ?? 0} unchanged.
					{/if}
				</div>
			{/if}

			<form onsubmit={handlePrepPreview} enctype="multipart/form-data" class="space-y-3.5">
				<div>
					<label
						for="prep-bank-file"
						class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
					>
						Preparation Bank JSON (.json) *
					</label>
					<FileInput
						id="prep-bank-file"
						name="file"
						accept=".json"
						placeholder="Choose Interview Bank .json file"
						required
					/>
				</div>
				<div class="flex justify-end">
					<Button type="submit" variant="secondary" size="md" disabled={prepBusy}>
						<Upload class="size-4" />
						<span>{prepBusy ? 'Validating...' : 'Preview preparation bank'}</span>
					</Button>
				</div>
			</form>

			{#if prepPreview}
				<div
					class="space-y-3 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--bg-subtle)]/50 p-3.5 text-[12px]"
				>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-[13px] font-semibold text-[var(--text-primary)]">
								{prepPreview.sourceName}
							</span>
							<StatusBadge dot tone="brand">{prepPreview.totalItems} items</StatusBadge>
						</div>
						<span class="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
							+{prepPreview.createdCount} new · ~{prepPreview.updatedCount} upd · ={
								prepPreview.unchangedCount
							}
							same
						</span>
					</div>

					<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
						<div
							class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-1.5"
						>
							<div class="text-[10.5px] text-[var(--text-muted)]">HR / Behavioral</div>
							<div class="font-mono text-[13px] font-semibold tabular-nums">
								{prepPreview.countsByCategory.behavioral ?? 0}
							</div>
						</div>
						<div
							class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-1.5"
						>
							<div class="text-[10.5px] text-[var(--text-muted)]">Technical</div>
							<div class="font-mono text-[13px] font-semibold tabular-nums">
								{prepPreview.countsByCategory.technical ?? 0}
							</div>
						</div>
						<div
							class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-1.5"
						>
							<div class="text-[10.5px] text-[var(--text-muted)]">Spoken English</div>
							<div class="font-mono text-[13px] font-semibold tabular-nums">
								{prepPreview.countsByCategory.english ?? 0}
							</div>
						</div>
						<div
							class="rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-2.5 py-1.5"
						>
							<div class="text-[10.5px] text-[var(--text-muted)]">Coding</div>
							<div class="font-mono text-[13px] font-semibold tabular-nums">
								{prepPreview.countsByCategory.coding ?? 0}
							</div>
						</div>
					</div>

					{#if prepPreview.changedItems.length > 0}
						<div class="space-y-1.5">
							<div class="text-[11.5px] font-medium text-[var(--status-warning-fg)]">
								Modified items ({prepPreview.changedItems.length} will create new content versions;
								prior attempt answers stay preserved):
							</div>
							<div
								class="max-h-40 divide-y divide-[var(--border-hairline)] overflow-y-auto rounded-[var(--radius-xs)] border border-[var(--border-hairline)] bg-[var(--bg-raised)]"
							>
								{#each prepPreview.changedItems as changed (changed.stableId)}
									<div class="flex items-center justify-between gap-2 px-2.5 py-1.5">
										<div class="min-w-0">
											<span class="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
												{changed.stableId}
											</span>
											<span class="ml-2 truncate text-[12px] text-[var(--text-secondary)]">
												{changed.title}
											</span>
										</div>
										<div class="flex shrink-0 items-center gap-1.5">
											{#if changed.preservesAttemptHistory}
												<StatusBadge tone="warning">Has history</StatusBadge>
											{/if}
											<span class="font-mono text-[11px] text-[var(--text-muted)]">
												v{changed.currentVersion} → v{changed.nextVersion}
											</span>
										</div>
									</div>
								{/each}
							</div>
						</div>
					{/if}

					<div
						class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5"
					>
						<Checkbox
							id="confirm-prep-backup"
							name="prepBackupConfirmed"
							value="true"
							defaultChecked={false}
							onCheckedChange={(v: boolean) => {
								prepBackupConfirmed = v;
							}}
							label="I verified a current backup and want to commit this preparation bank"
						/>
						<Button
							type="button"
							variant="primary"
							size="sm"
							disabled={!prepBackupConfirmed || prepBusy}
							onclick={handlePrepCommit}
						>
							<CheckCircle2 class="size-3.5" />
							<span>{prepBusy ? 'Committing...' : 'Commit bank import'}</span>
						</Button>
					</div>
				</div>
			{/if}
		</div>
	</section>

	<!-- Staged Dry Runs Pending Commit -->
	{#if dryRunRuns.length > 0}
		<section class="space-y-3">
			<h2 class="text-[14px] font-semibold text-[var(--text-primary)]">
				Staged Dry-Run Reports Ready to Commit
			</h2>
			{#each dryRunRuns as run (run.id)}
				<div
					class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--accent-border)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
				>
					<div
						class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--accent-soft)]/50 px-4 py-3"
					>
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-[13.5px] font-semibold text-[var(--text-primary)]">
								{run.sourceName}
							</span>
							<StatusBadge>{run.sourceFormat.toUpperCase()}</StatusBadge>
							<StatusBadge dot tone="brand">Staged Dry Run</StatusBadge>
						</div>
						<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
							{run.createdAt.slice(0, 16).replace('T', ' ')}
						</span>
					</div>

					<div class="space-y-3 p-4 text-[12px]">
						{#if run.report}
							{#if run.report.skippedDerivedSheets.length > 0}
								<div class="text-[var(--text-secondary)]">
									Skipped derived sheets:
									<span class="font-mono">{run.report.skippedDerivedSheets.join(', ')}</span>
								</div>
							{/if}

							{#if run.report.sheets.length > 0}
								<div class="grid gap-2 sm:grid-cols-2">
									{#each run.report.sheets as s (s.sheetName)}
										<div
											class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5"
										>
											<div
												class="flex items-center justify-between gap-2 font-medium text-[var(--text-primary)]"
											>
												<span>{s.sheetName}</span>
												<StatusBadge>{s.targetDomain}</StatusBadge>
											</div>
											<div
												class="mt-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums"
											>
												+{s.newCount} new · ~{s.updatedCount} upd · ={s.unchangedCount} same
												{#if s.reviewCount > 0}
													· {s.reviewCount} review
												{/if}
											</div>
											{#if s.formulaWarnings > 0 || s.unsafeUrlWarnings > 0}
												<div class="mt-1 text-[11px] text-[var(--status-warning-fg)]">
													Sanitized: {s.formulaWarnings} formulas · {s.unsafeUrlWarnings} unsafe
													URLs
												</div>
											{/if}
										</div>
									{/each}
								</div>
							{/if}
						{/if}

						<form
							method="POST"
							action="/settings?/commit&tab=import"
							{@attach enhance()}
							class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5"
						>
							<input type="hidden" name="importRunId" value={run.id} />
							<Checkbox
								id="confirm-backup-{run.id}"
								name="backupConfirmed"
								value="true"
								defaultChecked={false}
								onCheckedChange={(v: boolean) => setRunConfirmed(run.id, v)}
								label="I downloaded or verified a current JSON backup before committing"
							/>
							<Button
								type="submit"
								variant="primary"
								size="sm"
								disabled={!confirmedByRunId[run.id]}
							>
								<CheckCircle2 class="size-3.5" />
								<span>Commit import run</span>
							</Button>
						</form>
					</div>
				</div>
			{/each}
		</section>
	{/if}

	<!-- STEP 2: Import History DataTable -->
	<DataTable
		title="Import Run History"
		subtitle="Audit log of dry-run and committed file imports."
		countLabel="{runs.length} recent"
		isEmpty={runs.length === 0}
	>
		{#snippet empty()}
			<EmptyState
				title="No import runs staged yet"
				description="Upload an .xlsx workbook, CSV export, or JSON snapshot above to run a non-destructive dry run."
			/>
		{/snippet}

		{#snippet head()}
			<tr>
				<th>Source File</th>
				<th>Format</th>
				<th>Rows (New / Upd / Same)</th>
				<th>Review</th>
				<th>Status</th>
				<th>Created</th>
			</tr>
		{/snippet}

		{#snippet body()}
			{#each runs as run (run.id)}
				<tr>
					<td class="font-semibold text-[var(--text-primary)]">{run.sourceName}</td>
					<td><StatusBadge>{run.sourceFormat.toUpperCase()}</StatusBadge></td>
					<td class="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
						+{run.createdCount} / ~{run.updatedCount} / ={run.unchangedCount}
					</td>
					<td class="font-mono text-[12px] tabular-nums">{run.conflictCount}</td>
					<td>
						<StatusBadge
							dot
							tone={
								run.status === 'committed'
									? 'positive'
									: run.status === 'dry_run'
										? 'brand'
										: 'neutral'
							}
						>
							{stageLabel(run.status)}
						</StatusBadge>
					</td>
					<td class="font-mono text-[12px] text-[var(--text-muted)] tabular-nums">
						{run.createdAt.slice(0, 16).replace('T', ' ')}
					</td>
				</tr>
			{/each}
		{/snippet}

		{#snippet mobileCards()}
			{#each runs as run (run.id)}
				<div class="mobile-card space-y-2">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<div class="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
								{run.sourceName}
							</div>
							<div class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
								{run.sourceFormat.toUpperCase()} · {run.createdAt.slice(0, 16).replace('T', ' ')}
							</div>
						</div>
						<StatusBadge
							dot
							tone={
								run.status === 'committed'
									? 'positive'
									: run.status === 'dry_run'
										? 'brand'
										: 'neutral'
							}
						>
							{stageLabel(run.status)}
						</StatusBadge>
					</div>
					<div class="font-mono text-[11.5px] text-[var(--text-secondary)] tabular-nums">
						+{run.createdCount} new · ~{run.updatedCount} updated · ={run.unchangedCount} same ·
						{run.conflictCount} review
					</div>
				</div>
			{/each}
		{/snippet}
	</DataTable>

	<!-- STEP 3: Pending Reconciliation & Review Queue DataTable -->
	<DataTable
		title="Pending Reconciliation & Review Queue"
		subtitle="Ambiguous rows, unverified screenshots, or missing dates requiring owner decision."
		countLabel="{pendingReview.length} pending"
		isEmpty={pendingReview.length === 0}
	>
		{#snippet empty()}
			<div
				class="rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 text-[12.5px] text-[var(--text-muted)] shadow-[var(--shadow-sm)]"
			>
				No pending review queue items. All workspace records are reconciled.
			</div>
		{/snippet}

		{#snippet head()}
			<tr>
				<th>Category</th>
				<th>Reason &amp; Details</th>
				<th>Status</th>
				<th class="text-right">Decision</th>
			</tr>
		{/snippet}

		{#snippet body()}
			{#each pendingReview as item (item.id)}
				<tr>
					<td>
						<div class="font-semibold text-[var(--text-primary)]">{stageLabel(item.itemType)}</div>
						{#if item.entityId}
							<div class="font-mono text-[11px] text-[var(--text-muted)]">
								{item.entityId.slice(0, 8)}
							</div>
						{/if}
					</td>
					<td class="max-w-md">
						<div class="text-[12.5px] text-[var(--text-primary)]">{item.reason}</div>
						{#if item.resolutionNote}
							<div class="text-[11.5px] text-[var(--text-muted)]">Note: {item.resolutionNote}</div>
						{/if}
					</td>
					<td>
						<StatusBadge tone="warning">{stageLabel(item.status)}</StatusBadge>
					</td>
					<td class="text-right">
						<div class="inline-flex items-center gap-1.5">
							<form method="POST" action="/settings?/resolveReview&tab=import" {@attach enhance()}>
								<input type="hidden" name="reviewId" value={item.id} />
								<input type="hidden" name="resolution" value="resolved" />
								<Button type="submit" variant="secondary" size="sm">Resolve</Button>
							</form>
							<form method="POST" action="/settings?/resolveReview&tab=import" {@attach enhance()}>
								<input type="hidden" name="reviewId" value={item.id} />
								<input type="hidden" name="resolution" value="dismissed" />
								<Button type="submit" variant="ghost" size="sm">Dismiss</Button>
							</form>
						</div>
					</td>
				</tr>
			{/each}
		{/snippet}

		{#snippet mobileCards()}
			{#each pendingReview as item (item.id)}
				<div class="mobile-card space-y-2.5">
					<div class="flex items-start justify-between gap-2">
						<div class="min-w-0">
							<div class="text-[13.5px] font-semibold text-[var(--text-primary)]">
								{stageLabel(item.itemType)}
							</div>
							{#if item.entityId}
								<div class="font-mono text-[11px] text-[var(--text-muted)]">
									ID {item.entityId.slice(0, 8)}
								</div>
							{/if}
						</div>
						<StatusBadge tone="warning">{stageLabel(item.status)}</StatusBadge>
					</div>
					<p class="text-[12.5px] text-[var(--text-secondary)]">{item.reason}</p>
					<div class="grid grid-cols-2 gap-2 border-t border-[var(--border-hairline)] pt-2">
						<form method="POST" action="/settings?/resolveReview&tab=import" {@attach enhance()}>
							<input type="hidden" name="reviewId" value={item.id} />
							<input type="hidden" name="resolution" value="resolved" />
							<Button type="submit" variant="secondary" size="sm" class="w-full">Resolve</Button>
						</form>
						<form method="POST" action="/settings?/resolveReview&tab=import" {@attach enhance()}>
							<input type="hidden" name="reviewId" value={item.id} />
							<input type="hidden" name="resolution" value="dismissed" />
							<Button type="submit" variant="ghost" size="sm" class="w-full">Dismiss</Button>
						</form>
					</div>
				</div>
			{/each}
		{/snippet}
	</DataTable>
</div>
