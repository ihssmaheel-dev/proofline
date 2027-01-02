<script lang="ts">
	import { Button, Dialog, Input, Select } from '#lib/components/ui';
	import { Check, Copy, Download, Eye, Link2, Lock, ShieldCheck, ShieldOff } from '@lucide/svelte';

	interface ShareSummary {
		id: string;
		resumeId: string;
		label: string;
		hasPassword: boolean;
		expiresAt: string | null;
		revokedAt: string | null;
		viewCount: number;
		lastViewedAt: string | null;
		createdAt: string;
	}

	interface Props {
		open?: boolean;
		resumeId: string;
		resumeTitle: string;
	}

	let { open = $bindable(false), resumeId, resumeTitle }: Props = $props();

	let shares = $state<ShareSummary[]>([]);
	let loading = $state(false);
	let creating = $state(false);

	let label = $state('Recruiter Link');
	let expiryDays = $state<0 | 7 | 30 | 90>(7);
	let passcode = $state('');
	let preferredMode = $state<'view' | 'download'>('view');

	let createdViewUrl = $state('');
	let copiedKind = $state<'view' | 'download' | null>(null);
	let notice = $state('');
	let errorMsg = $state('');

	const createdDownloadUrl = $derived(createdViewUrl ? `${createdViewUrl}/download` : '');

	async function loadShares() {
		if (!resumeId) return;
		loading = true;
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/shares`);
			if (!res.ok) throw new Error('Could not load share links');
			const data = (await res.json()) as { shares: ShareSummary[] };
			shares = data.shares;
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not fetch share links';
		} finally {
			loading = false;
		}
	}

	async function createLink(e: SubmitEvent) {
		e.preventDefault();
		if (creating) return;
		creating = true;
		copiedKind = null;
		notice = '';
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/shares`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					label: label.trim() || 'Shared link',
					expiryDays,
					passcode: passcode.trim()
				})
			});
			const data = (await res.json()) as {
				shareUrl?: string;
				error?: string;
			};
			if (!res.ok || !data.shareUrl) {
				throw new Error(data.error || 'Could not create share link');
			}
			createdViewUrl = data.shareUrl;
			passcode = '';
			notice = 'Private link ready.';
			await loadShares();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Failed to create share link';
		} finally {
			creating = false;
		}
	}

	async function toggleRevoke(share: ShareSummary) {
		const nextRevoked = share.revokedAt === null;
		errorMsg = '';
		notice = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/shares`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ shareId: share.id, revoked: nextRevoked })
			});
			if (!res.ok) throw new Error('Could not update link');
			const { share: updated } = (await res.json()) as { share: ShareSummary };
			shares = shares.map((s) => (s.id === updated.id ? updated : s));
			notice = nextRevoked ? 'Link turned off immediately.' : 'Link turned back on.';
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Action failed';
		}
	}

	async function copyText(url: string, kind: 'view' | 'download') {
		if (!url) return;
		try {
			await navigator.clipboard.writeText(url);
			copiedKind = kind;
			setTimeout(() => (copiedKind = null), 2000);
		} catch {
			errorMsg = 'Select and copy the link manually.';
		}
	}

	function shareStatus(s: ShareSummary): 'Disabled' | 'Expired' | 'Active' {
		if (s.revokedAt !== null) return 'Disabled';
		if (s.expiresAt !== null && Date.now() > new Date(s.expiresAt).getTime()) return 'Expired';
		return 'Active';
	}

	$effect(() => {
		if (open && resumeId) {
			createdViewUrl = '';
			copiedKind = null;
			notice = '';
			errorMsg = '';
			void loadShares();
		}
	});
</script>

<Dialog
	bind:open
	title="Share “{resumeTitle || 'Untitled resume'}”"
	description="Create private links that let visitors either view your resume online with a download button or start an instant PDF file download as soon as they click."
	maxWidth="md:max-w-lg"
>
	<div class="space-y-4">
		{#if notice}
			<p
				class="border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3 py-2 text-xs font-medium text-[var(--status-positive-fg)]"
				role="status"
			>
				{notice}
			</p>
		{/if}
		{#if errorMsg}
			<p
				class="border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3 py-2 text-xs font-medium text-[var(--status-critical-fg)]"
				role="alert"
			>
				{errorMsg}
			</p>
		{/if}

		<form class="space-y-3 border border-border bg-muted/40 p-3.5" onsubmit={createLink}>
			<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
				<label class="block space-y-1">
					<span class="text-xs font-semibold text-muted-foreground">Link Name</span>
					<Input
						bind:value={label}
						placeholder="e.g. Stripe Hiring Team"
						class="h-9 bg-card text-xs"
					/>
				</label>
				<div class="space-y-1">
					<span class="block text-xs font-semibold text-muted-foreground">Expires</span>
					<Select
						value={String(expiryDays)}
						options={[
							{ value: '7', label: 'In 7 days' },
							{ value: '30', label: 'In 30 days' },
							{ value: '90', label: 'In 90 days' },
							{ value: '0', label: 'Never expires' }
						]}
						onValueChange={(v) => {
							const parsed = Number(v);
							if (parsed === 0 || parsed === 7 || parsed === 30 || parsed === 90) {
								expiryDays = parsed;
							}
						}}
						ariaLabel="Expiry"
						class="h-9 text-xs"
					/>
				</div>
			</div>

			<div class="space-y-1">
				<span class="block text-xs font-semibold text-muted-foreground">Primary Link Style</span>
				<div class="grid grid-cols-2 gap-1.5 border border-border bg-card p-1">
					<button
						type="button"
						aria-pressed={preferredMode === 'view'}
						onclick={() => (preferredMode = 'view')}
						class="py-1.5 text-xs font-semibold transition {preferredMode === 'view'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Open Page + Download
					</button>
					<button
						type="button"
						aria-pressed={preferredMode === 'download'}
						onclick={() => (preferredMode = 'download')}
						class="py-1.5 text-xs font-semibold transition {preferredMode === 'download'
							? 'bg-primary text-primary-foreground'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Instant PDF Download
					</button>
				</div>
			</div>

			<label class="block space-y-1">
				<span class="flex items-center justify-between text-xs font-semibold text-muted-foreground">
					<span>Optional Passcode</span>
					<span class="text-[11px] font-normal">min 8 characters</span>
				</span>
				<Input
					type="password"
					bind:value={passcode}
					placeholder="Leave blank for open access"
					class="h-9 bg-card text-xs"
				/>
			</label>

			<Button
				type="submit"
				variant="primary"
				pending={creating}
				disabled={creating}
				class="w-full gap-1.5"
			>
				<Link2 class="size-3.5" />
				{creating ? 'Creating private link...' : 'Generate Share Link'}
			</Button>
		</form>

		{#if createdViewUrl}
			<div class="space-y-3 border border-primary/35 bg-[var(--accent-soft)]/60 p-3.5">
				<span class="block text-[11px] font-semibold text-[var(--text-primary)]">
					Copy your link now — for security it is only displayed right after creation.
				</span>

				<div class="space-y-1.5">
					<span class="block text-[11px] font-semibold text-foreground">
						{preferredMode === 'view'
							? 'Primary Link — View Online & Download'
							: 'Primary Link — Instant PDF File Download'}
					</span>
					<div class="flex items-center gap-2">
						<Input
							readonly
							value={preferredMode === 'download' ? createdDownloadUrl : createdViewUrl}
							class="h-8 bg-card text-xs"
							onclick={(e: MouseEvent) => (e.currentTarget as HTMLInputElement).select()}
						/>
						<Button
							type="button"
							variant="primary"
							size="sm"
							onclick={() =>
								copyText(
									preferredMode === 'download' ? createdDownloadUrl : createdViewUrl,
									preferredMode
								)
							}
							class="shrink-0 gap-1"
						>
							{#if copiedKind === preferredMode}
								<Check class="size-3.5" />
								Copied
							{:else}
								<Copy class="size-3.5" />
								Copy
							{/if}
						</Button>
					</div>
				</div>

				<div class="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
					<span class="truncate text-[11px] text-muted-foreground">
						{preferredMode === 'download'
							? 'Need the web page link instead?'
							: 'Want a direct instant-download link?'}
					</span>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onclick={() =>
							copyText(
								preferredMode === 'download' ? createdViewUrl : createdDownloadUrl,
								preferredMode === 'download' ? 'view' : 'download'
							)
						}
						class="shrink-0 gap-1 bg-card"
					>
						<Download class="size-3" />
						{preferredMode === 'download' ? 'Copy Page Link' : 'Copy Instant Download Link'}
					</Button>
				</div>
			</div>
		{/if}

		<div class="space-y-2 pt-1">
			<h4 class="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
				Your Shared Links
			</h4>

			{#if loading}
				<div class="h-16 animate-pulse border border-border bg-muted/40"></div>
			{:else if shares.length === 0}
				<p class="border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
					No shared links created for this resume yet.
				</p>
			{:else}
				<div class="space-y-2">
					{#each shares as share (share.id)}
						<div class="flex items-center justify-between gap-3 border border-border bg-card p-2.5">
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="truncate text-xs font-semibold text-foreground">{share.label}</span>
									<span
										class="px-1.5 py-0.5 text-[10px] font-semibold {shareStatus(share) === 'Active'
											? 'bg-[var(--status-positive-bg)] text-[var(--status-positive-fg)]'
											: shareStatus(share) === 'Disabled'
												? 'bg-[var(--status-critical-bg)] text-[var(--status-critical-fg)]'
												: 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'}"
									>
										{shareStatus(share)}
									</span>
									{#if share.hasPassword}
										<span
											class="inline-flex items-center gap-1 bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]"
										>
											<Lock class="size-2.5" />
											Passcode
										</span>
									{/if}
								</div>
								<div
									class="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground"
								>
									<span class="inline-flex items-center gap-1">
										<Eye class="size-3" />
										{share.viewCount}
										{share.viewCount === 1 ? 'visit' : 'visits'}
									</span>
									<span>
										{share.expiresAt
											? `Expires ${new Date(share.expiresAt).toLocaleDateString()}`
											: 'No expiry'}
									</span>
								</div>
							</div>

							<Button
								type="button"
								variant={share.revokedAt ? 'primary' : 'secondary'}
								size="sm"
								onclick={() => toggleRevoke(share)}
								class="shrink-0 gap-1"
							>
								{#if share.revokedAt}
									<ShieldCheck class="size-3" />
									Restore
								{:else}
									<ShieldOff class="size-3" />
									Disable
								{/if}
							</Button>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</Dialog>
