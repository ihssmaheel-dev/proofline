<script lang="ts">
	import { Button, Drawer } from '#lib/components/ui';
	import type { ResumeSnapshot } from '#lib/resume/schema';
	import type { ResumeVersionSource } from '#lib/resume/types';
	import { History, RotateCcw, Save } from '@lucide/svelte';

	// List payload is metadata-only (json_extract on Turso) — no snapshot blobs.
	// The full snapshot is fetched by id only when a version is restored.
	interface VersionRow {
		id: string;
		source: ResumeVersionSource;
		label: string;
		snapshotTitle: string | null;
		snapshotTpl: string | null;
		createdAt: string;
	}

	interface Props {
		open?: boolean;
		resumeId: string;
		currentSnapshot: ResumeSnapshot;
		onRestored: (snapshot: ResumeSnapshot, version?: number) => void;
	}

	let { open = $bindable(false), resumeId, currentSnapshot, onRestored }: Props = $props();

	let versions = $state<VersionRow[]>([]);
	let loading = $state(false);
	let saving = $state(false);
	let restoringId = $state<string | null>(null);
	let notice = $state('');
	let errorMsg = $state('');

	const SOURCE_LABELS: Record<ResumeVersionSource, string> = {
		manual: 'Saved by You',
		restore: 'Before Restore',
		import: 'Imported'
	};

	async function loadVersions() {
		loading = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/versions`);
			if (!res.ok) throw new Error('Could not load saved history');
			const data = (await res.json()) as { versions: VersionRow[] };
			versions = data.versions;
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not load saved history';
		} finally {
			loading = false;
		}
	}

	async function saveManualSnapshot() {
		saving = true;
		notice = '';
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/versions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					source: 'manual',
					label: `Saved version · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
					snapshot: currentSnapshot
				})
			});
			if (!res.ok) throw new Error('Could not save this version');
			notice = 'Saved to your resume history.';
			await loadVersions();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not save version';
		} finally {
			saving = false;
		}
	}

	async function restoreVersion(versionId: string) {
		restoringId = versionId;
		notice = '';
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resumeId}/versions`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'restore',
					versionId
				})
			});
			if (!res.ok) throw new Error('Could not restore version');
			const data = (await res.json()) as { snapshot: ResumeSnapshot; version?: number };
			onRestored(data.snapshot, data.version);
			notice = 'Version restored. Your previous copy was saved automatically.';
			await loadVersions();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Restore failed';
		} finally {
			restoringId = null;
		}
	}

	$effect(() => {
		if (open) {
			void loadVersions();
		}
	});
</script>

<Drawer
	bind:open
	title="Saved History"
	subtitle="Restore points saved safely whenever you save a version manually."
>
	<div class="space-y-4">
		<Button
			type="button"
			variant="primary"
			pending={saving}
			disabled={saving}
			onclick={saveManualSnapshot}
			class="w-full gap-1.5"
		>
			<Save class="size-3.5" />
			{saving ? 'Saving...' : 'Save Current Version'}
		</Button>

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

		{#if loading}
			<div class="space-y-2.5" aria-busy="true">
				{#each [1, 2, 3] as i (i)}
					<div class="h-20 animate-pulse border border-border bg-card"></div>
				{/each}
			</div>
		{:else if versions.length === 0}
			<div class="border border-dashed border-border bg-card p-6 text-center">
				<History class="mx-auto size-5 text-muted-foreground" />
				<p class="mt-2 text-sm font-medium text-foreground">No saved versions yet</p>
				<p class="mt-1 text-xs text-muted-foreground">
					Save your current version above to build a restore timeline.
				</p>
			</div>
		{:else}
			<div class="space-y-2.5">
				{#each versions as ver (ver.id)}
					<div class="border border-border bg-card p-3.5 shadow-[var(--shadow-sm)]">
						<div class="flex items-start justify-between gap-2">
							<div class="min-w-0">
								<div class="flex flex-wrap items-center gap-1.5">
									<span
										class="bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]"
									>
										{SOURCE_LABELS[ver.source]}
									</span>
									<span class="text-[11px] text-muted-foreground">
										{new Date(ver.createdAt).toLocaleString(undefined, {
											month: 'short',
											day: 'numeric',
											hour: '2-digit',
											minute: '2-digit'
										})}
									</span>
								</div>
								<p class="mt-1.5 truncate text-xs font-semibold text-foreground">{ver.label}</p>
								<p class="mt-0.5 truncate text-[11px] text-muted-foreground capitalize">
									{ver.snapshotTitle ?? 'Untitled resume'} · {ver.snapshotTpl ?? 'atelier'} style
								</p>
							</div>
							<Button
								type="button"
								variant="secondary"
								size="sm"
								disabled={restoringId === ver.id}
								pending={restoringId === ver.id}
								onclick={() => restoreVersion(ver.id)}
								class="shrink-0 gap-1"
							>
								<RotateCcw class="size-3" />
								{restoringId === ver.id ? 'Restoring...' : 'Restore'}
							</Button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</Drawer>
