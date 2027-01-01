<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		AlertTriangle,
		Check,
		Copy,
		Download,
		FileSpreadsheet,
		KeyRound,
		LogOut,
		SlidersHorizontal,
		Trash2
	} from '@lucide/svelte';
	import {
		Button,
		Checkbox,
		DataTable,
		EmptyState,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let selectedTheme = $derived(data.prefs.theme ?? 'system');
	let selectedDensity = $derived(data.prefs.density === 'dense' ? 'dense' : 'comfortable');
	let copiedToken = $state(false);

	const themeOptions: SelectOption[] = [
		{ value: 'system', label: 'System (Follow OS)' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];

	const densityOptions: SelectOption[] = [
		{ value: 'comfortable', label: 'Comfortable' },
		{ value: 'dense', label: 'Dense (Compact tables)' }
	];

	const csvExports = [
		{
			entity: 'applications',
			label: 'Applications',
			format: 'CSV',
			desc: 'Submissions & stage log'
		},
		{
			entity: 'jobs',
			label: 'Opportunities',
			format: 'CSV',
			desc: 'Verified leads & rubric scores'
		},
		{ entity: 'contacts', label: 'Contacts', format: 'CSV', desc: 'Recruiters & outreach status' },
		{
			entity: 'companies',
			label: 'Target Companies',
			format: 'CSV',
			desc: 'Watchlist & sponsor history'
		}
	] as const;

	async function copyToken(rawToken: string) {
		try {
			await navigator.clipboard.writeText(rawToken);
			copiedToken = true;
			setTimeout(() => (copiedToken = false), 2000);
		} catch {
			copiedToken = false;
		}
	}
</script>

<svelte:head>
	<title>Settings — Proofline</title>
</svelte:head>

<div class="space-y-6">
	{#if form?.error}
		<div
			role="alert"
			class="rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-critical-fg)]"
		>
			{form.error}
		</div>
	{/if}

	{#if form?.savedPrefs}
		<div
			class="rounded-[var(--radius-control)] border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3.5 py-2.5 text-[13px] text-[var(--status-positive-fg)]"
		>
			Workspace preferences saved and applied.
		</div>
	{/if}

	{#if form?.createdToken}
		<div
			class="rounded-[var(--radius-surface)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 text-[var(--status-warning-fg)] shadow-[var(--shadow-sm)]"
		>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<div class="flex items-center gap-2 font-semibold">
					<AlertTriangle class="size-4 shrink-0" />
					<span>One-time token created for {form.createdToken.name} — copy it now!</span>
				</div>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					onclick={() => copyToken(form.createdToken?.rawToken ?? '')}
				>
					{#if copiedToken}
						<Check class="size-3.5" />
						<span>Copied</span>
					{:else}
						<Copy class="size-3.5" />
						<span>Copy token</span>
					{/if}
				</Button>
			</div>
			<p class="mt-1 text-[12px]">
				This bearer token is shown once and stored as a SHA-256 hash on the server.
			</p>
			<pre
				class="mt-2.5 overflow-x-auto rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)] select-all"
				>{form.createdToken.rawToken}</pre>
		</div>
	{/if}

	<!-- SECTION 1: Workspace & Appearance Settings (Real Divided Setting Rows) -->
	<section
		id="preferences"
		class="scroll-mt-20 overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="flex items-center gap-2 border-b border-[var(--border-hairline)] px-4 py-3 md:px-5">
			<SlidersHorizontal class="size-4 text-[var(--text-muted)]" />
			<div>
				<h2 class="text-[14px] font-semibold text-[var(--text-primary)]">
					Workspace &amp; Appearance
				</h2>
				<p class="text-[11.5px] text-[var(--text-muted)]">
					Timezones, weekly submission targets, focus budget, theme, and table density.
				</p>
			</div>
		</div>

		<form method="POST" action="?/savePreferences" {@attach enhance()}>
			<div class="divide-y divide-[var(--border-hairline)]">
				<!-- Row: Timezone & Default Resume -->
				<div
					class="grid gap-3 px-4 py-4 md:grid-cols-[minmax(200px,0.85fr)_minmax(0,1.25fr)] md:items-start md:gap-6 md:px-5"
				>
					<div>
						<div class="text-[13px] font-medium text-[var(--text-primary)]">
							Locale &amp; Resume Default
						</div>
						<p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
							Active IANA timezone for dual-TZ interviews and default tailored resume tag.
						</p>
					</div>
					<div class="grid gap-3 sm:grid-cols-2">
						<div>
							<label
								for="pref-tz"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Active timezone (IANA)
							</label>
							<Input
								id="pref-tz"
								name="timezone"
								required
								defaultValue={data.prefs.timezone}
								placeholder="Asia/Kolkata"
								mono
							/>
						</div>
						<div>
							<label
								for="pref-resume"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Default resume version
							</label>
							<Input
								id="pref-resume"
								name="defaultResumeVersion"
								defaultValue={data.prefs.defaultResumeVersion}
								mono
							/>
						</div>
					</div>
				</div>

				<!-- Row: Goals & Cadence -->
				<div
					class="grid gap-3 px-4 py-4 md:grid-cols-[minmax(200px,0.85fr)_minmax(0,1.25fr)] md:items-start md:gap-6 md:px-5"
				>
					<div>
						<div class="text-[13px] font-medium text-[var(--text-primary)]">
							Weekly Targets &amp; Follow-up Cadence
						</div>
						<p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
							Shapes Today's focus budget bar and automatic post-application reminder dates.
						</p>
					</div>
					<div class="grid gap-3 sm:grid-cols-2">
						<div>
							<label
								for="pref-weekly"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Weekly target (submitted apps)
							</label>
							<Input
								id="pref-weekly"
								name="weeklyTarget"
								type="number"
								min={1}
								max={50}
								defaultValue={data.prefs.weeklyTarget}
								mono
							/>
						</div>
						<div>
							<label
								for="pref-minutes"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Daily action budget (min)
							</label>
							<Input
								id="pref-minutes"
								name="dailyActionMinutes"
								type="number"
								min={15}
								max={240}
								defaultValue={data.prefs.dailyActionMinutes}
								mono
							/>
						</div>
						<div>
							<label
								for="pref-fu1"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								1st follow-up (days)
							</label>
							<Input
								id="pref-fu1"
								name="followUpDays"
								type="number"
								min={1}
								max={30}
								defaultValue={data.prefs.followUpDays}
								mono
							/>
						</div>
						<div>
							<label
								for="pref-fu2"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								2nd follow-up (days)
							</label>
							<Input
								id="pref-fu2"
								name="secondFollowUpDays"
								type="number"
								min={2}
								max={60}
								defaultValue={data.prefs.secondFollowUpDays}
								mono
							/>
						</div>
					</div>
				</div>

				<!-- Row: Appearance -->
				<div
					class="grid gap-3 px-4 py-4 md:grid-cols-[minmax(200px,0.85fr)_minmax(0,1.25fr)] md:items-start md:gap-6 md:px-5"
				>
					<div>
						<div class="text-[13px] font-medium text-[var(--text-primary)]">
							Interface Theme &amp; Density
						</div>
						<p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
							Controls default color scheme and row height across workspace tables.
						</p>
					</div>
					<div class="grid gap-3 sm:grid-cols-2">
						<div>
							<label
								for="pref-theme"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Theme
							</label>
							<Select
								id="pref-theme"
								name="theme"
								bind:value={selectedTheme}
								options={themeOptions}
							/>
						</div>
						<div>
							<label
								for="pref-density"
								class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
							>
								Table &amp; row density
							</label>
							<Select
								id="pref-density"
								name="density"
								bind:value={selectedDensity}
								options={densityOptions}
							/>
						</div>
					</div>
				</div>

				<!-- Row: Source Policy -->
				<div
					class="grid gap-3 px-4 py-4 md:grid-cols-[minmax(200px,0.85fr)_minmax(0,1.25fr)] md:items-start md:gap-6 md:px-5"
				>
					<div>
						<div class="text-[13px] font-medium text-[var(--text-primary)]">
							Source &amp; Verification Policy
						</div>
						<p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
							Reminder displayed in exports and documentation for trusted role criteria.
						</p>
					</div>
					<div>
						<label for="pref-policy" class="sr-only">Source and integrity policy note</label>
						<Textarea
							id="pref-policy"
							name="sourcePolicyNote"
							rows={2}
							defaultValue={data.prefs.sourcePolicyNote}
						/>
					</div>
				</div>
			</div>

			<div
				class="flex items-center justify-end border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-4 py-3 md:px-5"
			>
				<Button type="submit" variant="primary" size="md">Save preferences</Button>
			</div>
		</form>
	</section>

	<!-- SECTION 2: Scoped Assistant / API Credentials + DataTable -->
	<section id="integrations" class="scroll-mt-20 space-y-4">
		<div
			class="overflow-hidden rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
		>
			<div
				class="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3 md:px-5"
			>
				<div class="flex items-center gap-2">
					<KeyRound class="size-4 text-[var(--text-muted)]" />
					<div>
						<h2 class="text-[14px] font-semibold text-[var(--text-primary)]">
							Scoped API &amp; MCP Credentials
						</h2>
						<p class="text-[11.5px] text-[var(--text-muted)]">
							Bearer tokens for Tris / MCP clients with least-privilege scope enforcement.
						</p>
					</div>
				</div>
				<a
					href="/api/v1/openapi.json"
					target="_blank"
					rel="noopener noreferrer"
					class="font-mono text-[11.5px] font-medium text-[var(--accent)] hover:underline"
				>
					openapi.json ->
				</a>
			</div>

			<form
				method="POST"
				action="?/createCredential"
				{@attach enhance()}
				class="space-y-4 p-4 md:p-5"
			>
				<div class="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
					<div>
						<label
							for="tok-name"
							class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
						>
							Token label *
						</label>
						<Input id="tok-name" name="name" required placeholder="e.g., Tris Local MCP Server" />
					</div>
					<div>
						<label
							for="tok-exp"
							class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
						>
							Expires (days)
						</label>
						<Input
							id="tok-exp"
							name="expiresInDays"
							type="number"
							min={1}
							max={365}
							defaultValue="90"
							mono
						/>
					</div>
				</div>

				<div>
					<div class="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
						Allowed scopes *
					</div>
					<div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
						{#each data.availableScopes as scope (scope)}
							<div
								class="rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-2.5 py-2"
							>
								<Checkbox
									name="scopes"
									value={scope}
									defaultChecked={scope === 'overview:read' || scope === 'jobs:read'}
								>
									<span class="font-mono text-[12px]">{scope}</span>
								</Checkbox>
							</div>
						{/each}
					</div>
				</div>

				<div class="flex justify-end">
					<Button type="submit" variant="primary" size="md">Create scoped token</Button>
				</div>
			</form>
		</div>

		<DataTable
			title="Issued Credentials"
			subtitle="Tokens are stored hashed and can be revoked immediately."
			countLabel={data.credentials.length}
			isEmpty={data.credentials.length === 0}
		>
			{#snippet empty()}
				<EmptyState
					title="No API tokens issued"
					description="Create a scoped bearer token above to authorize MCP or external script sync."
				/>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Label &amp; Prefix</th>
					<th>Scopes</th>
					<th>Status</th>
					<th>Created</th>
					<th class="text-right">Action</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each data.credentials as cred (cred.id)}
					<tr>
						<td>
							<div class="font-semibold text-[var(--text-primary)]">{cred.name}</div>
							<div class="font-mono text-[11.5px] text-[var(--text-muted)]">
								{cred.tokenPrefix}…
							</div>
						</td>
						<td>
							<div class="flex flex-wrap gap-1">
								{#each cred.scopes as s (s)}
									<span
										class="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
									>
										{s}
									</span>
								{/each}
							</div>
						</td>
						<td>
							{#if cred.revokedAt}
								<StatusBadge tone="critical">Revoked</StatusBadge>
							{:else}
								<StatusBadge dot tone="positive">Active</StatusBadge>
							{/if}
						</td>
						<td class="font-mono text-[12px] text-[var(--text-secondary)] tabular-nums">
							{cred.createdAt.slice(0, 10)}
						</td>
						<td class="text-right">
							{#if !cred.revokedAt}
								<form method="POST" action="?/revokeCredential" {@attach enhance()}>
									<input type="hidden" name="credentialId" value={cred.id} />
									<Button type="submit" variant="danger" size="sm">
										<Trash2 class="size-3.5" />
										<span>Revoke</span>
									</Button>
								</form>
							{:else}
								<span class="text-[12px] text-[var(--text-muted)]">—</span>
							{/if}
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each data.credentials as cred (cred.id)}
					<div class="mobile-card space-y-2.5">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="truncate text-[14px] font-semibold text-[var(--text-primary)]">
									{cred.name}
								</div>
								<div class="font-mono text-[11.5px] text-[var(--text-muted)]">
									{cred.tokenPrefix}… · Created {cred.createdAt.slice(0, 10)}
								</div>
							</div>
							{#if cred.revokedAt}
								<StatusBadge tone="critical">Revoked</StatusBadge>
							{:else}
								<StatusBadge dot tone="positive">Active</StatusBadge>
							{/if}
						</div>
						<div class="flex flex-wrap gap-1">
							{#each cred.scopes as s (s)}
								<span
									class="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)]"
								>
									{s}
								</span>
							{/each}
						</div>
						{#if !cred.revokedAt}
							<div class="border-t border-[var(--border-hairline)] pt-2">
								<form method="POST" action="?/revokeCredential" {@attach enhance()}>
									<input type="hidden" name="credentialId" value={cred.id} />
									<Button type="submit" variant="danger" size="sm" class="w-full">
										<Trash2 class="size-3.5" />
										<span>Revoke token</span>
									</Button>
								</form>
							</div>
						{/if}
					</div>
				{/each}
			{/snippet}
		</DataTable>
	</section>

	<!-- SECTION 3: Portable Backups, Exports & Import Entry -->
	<section id="exports" class="scroll-mt-20 space-y-4">
		<div
			class="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-4 shadow-[var(--shadow-sm)] md:px-5"
		>
			<div class="flex items-start gap-3">
				<span
					class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--accent)]"
				>
					<FileSpreadsheet class="size-4" />
				</span>
				<div>
					<h2 class="text-[13.5px] font-semibold text-[var(--text-primary)]">
						Import Workbooks &amp; Reconcile Queue
					</h2>
					<p class="mt-0.5 text-[12px] text-[var(--text-secondary)]">
						Stage .xlsx, .csv, or .json snapshots with dry-run diff previews and resolve pending
						reconciliation items.
					</p>
				</div>
			</div>
			<a
				href="/settings/import"
				class="inline-flex h-10 items-center rounded-[var(--radius-control)] bg-[var(--brand)] px-3.5 text-[13px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)] md:h-9 md:text-[12.5px]"
			>
				Open Import &amp; Reconcile ->
			</a>
		</div>

		<DataTable
			title="Portable Exports & Backups"
			subtitle="Download clean CSV slices or a complete JSON snapshot before making bulk edits."
		>
			{#snippet toolbar()}
				<a
					href="/api/v1/export?format=json"
					class="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--brand)] px-3 text-[12.5px] font-medium text-[var(--brand-fg)] hover:bg-[var(--brand-hover)]"
				>
					<Download class="size-3.5" />
					<span>Full Backup (.json)</span>
				</a>
			{/snippet}

			{#snippet head()}
				<tr>
					<th>Dataset</th>
					<th>Contents</th>
					<th>Format</th>
					<th class="text-right">Download</th>
				</tr>
			{/snippet}

			{#snippet body()}
				{#each csvExports as item (item.entity)}
					<tr>
						<td class="font-semibold text-[var(--text-primary)]">{item.label}</td>
						<td class="text-[var(--text-secondary)]">{item.desc}</td>
						<td><StatusBadge>{item.format}</StatusBadge></td>
						<td class="text-right">
							<a
								href={`/api/v1/export?format=csv&entity=${item.entity}`}
								class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-2.5 text-[12px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
							>
								<Download class="size-3.5 text-[var(--text-muted)]" />
								<span>Export CSV</span>
							</a>
						</td>
					</tr>
				{/each}
			{/snippet}

			{#snippet mobileCards()}
				{#each csvExports as item (item.entity)}
					<div class="mobile-card flex items-center justify-between gap-3">
						<div class="min-w-0">
							<div class="text-[13.5px] font-semibold text-[var(--text-primary)]">
								{item.label}
							</div>
							<div class="text-[12px] text-[var(--text-muted)]">{item.desc}</div>
						</div>
						<a
							href={`/api/v1/export?format=csv&entity=${item.entity}`}
							class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3 text-[12.5px] font-medium text-[var(--text-primary)]"
						>
							<Download class="size-3.5 text-[var(--text-muted)]" />
							<span>CSV</span>
						</a>
					</div>
				{/each}
			{/snippet}
		</DataTable>
	</section>

	<!-- SECTION 4: Session Security -->
	<section
		id="security"
		class="scroll-mt-20 overflow-hidden rounded-[var(--radius-surface)] border border-[var(--status-critical-border)]/60 bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
	>
		<div class="flex flex-wrap items-center justify-between gap-3 p-4 md:px-5">
			<div>
				<h2 class="text-[13.5px] font-semibold text-[var(--text-primary)]">Session Security</h2>
				<p class="mt-0.5 text-[12px] text-[var(--text-secondary)]">
					Immediately invalidate all active owner browser sessions across devices.
				</p>
			</div>
			<form method="POST" action="?/revokeAllSessions">
				<Button type="submit" variant="danger" size="md">
					<LogOut class="size-4" />
					<span>Sign out all devices</span>
				</Button>
			</form>
		</div>
	</section>
</div>
