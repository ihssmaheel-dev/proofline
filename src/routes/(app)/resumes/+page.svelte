<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { Button, EmptyState, Input, PageHeader, Select, StatusBadge } from '#lib/components/ui';
	import ResumeThumb from '#lib/components/resume/ResumeThumb.svelte';
	import ShareDialog from '#lib/components/resume/ShareDialog.svelte';
	import { TEMPLATE_META, type ResumeSnapshot } from '#lib/resume/schema';
	import {
		Copy,
		Download,
		FileDown,
		FilePlus2,
		FolderOpen,
		Share2,
		Trash2,
		Upload,
		Undo2
	} from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type LibraryResume = PageData['resumes'][number];

	let queryDraft = $derived(data.filters.q);
	let busyId = $state<string | null>(null);
	let creating = $state<'blank' | 'starter' | null>(null);
	let notice = $state('');
	let errorMsg = $state('');
	let confirmDeleteId = $state<string | null>(null);
	let deletedSnapshot = $state<ResumeSnapshot | null>(null);
	let shareOpen = $state(false);
	let shareTarget = $state<{ id: string; title: string } | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let searchTimer: ReturnType<typeof setTimeout> | null = null;

	function filterUrl(overrides: { q?: string; company?: string; sort?: string; page?: number }) {
		const params = new URLSearchParams();
		const q = overrides.q ?? data.filters.q;
		const company = overrides.company ?? data.filters.company;
		const sort = overrides.sort ?? data.filters.sort;
		const pg = overrides.page ?? 1;
		if (q.trim()) params.set('q', q.trim());
		if (company !== 'all') params.set('company', company);
		if (sort !== 'recent') params.set('sort', sort);
		if (pg > 1) params.set('page', String(pg));
		const qs = params.toString();
		return qs ? `/resumes?${qs}` : '/resumes';
	}

	function onSearchInput(value: string) {
		queryDraft = value;
		if (searchTimer) clearTimeout(searchTimer);
		searchTimer = setTimeout(() => {
			void goto(filterUrl({ q: value }), { replaceState: true });
		}, 300);
	}

	function templateLabel(tpl: string | null | undefined): string {
		return TEMPLATE_META.find((t) => t.id === tpl)?.name ?? 'Atelier';
	}

	function formatUpdated(iso: string): string {
		return new Date(iso).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	async function createResume(blank: boolean) {
		creating = blank ? 'blank' : 'starter';
		errorMsg = '';
		try {
			const res = await fetch('/api/v1/resumes', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'create', blank })
			});
			if (!res.ok) throw new Error('Could not create that resume');
			const data = (await res.json()) as { resume: { id: string } };
			await goto(`/resumes/${data.resume.id}`);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not create that resume';
			creating = null;
		}
	}

	async function duplicateResume(resume: LibraryResume) {
		busyId = resume.id;
		errorMsg = '';
		notice = '';
		try {
			const res = await fetch('/api/v1/resumes', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'duplicate', sourceId: resume.id })
			});
			if (!res.ok) throw new Error('Could not duplicate that resume');
			notice = 'Resume duplicated.';
			await invalidateAll();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not duplicate that resume';
		} finally {
			busyId = null;
		}
	}

	function downloadPdf(resume: LibraryResume) {
		const a = document.createElement('a');
		a.href = `/api/v1/resumes/${resume.id}/pdf`;
		a.download = '';
		document.body.appendChild(a);
		a.click();
		a.remove();
	}

	async function downloadBackup(resume: LibraryResume) {
		busyId = resume.id;
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resume.id}`);
			if (!res.ok) throw new Error('Could not load that resume');
			const { resume: full } = (await res.json()) as {
				resume: {
					title: string;
					company: string;
					tags: string;
					content: unknown;
					style: unknown;
				};
			};
			const snapshot: ResumeSnapshot = {
				title: full.title,
				company: full.company,
				tags: full.tags,
				content: full.content as ResumeSnapshot['content'],
				style: full.style as ResumeSnapshot['style']
			};
			const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = `${full.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'resume'}.json`;
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Backup download failed';
		} finally {
			busyId = null;
		}
	}

	async function deleteResume(resume: LibraryResume) {
		busyId = resume.id;
		errorMsg = '';
		notice = '';
		try {
			const res = await fetch(`/api/v1/resumes/${resume.id}`, { method: 'DELETE' });
			if (!res.ok) throw new Error('Could not delete that resume');
			const data = (await res.json()) as { deletedSnapshot: ResumeSnapshot };
			deletedSnapshot = data.deletedSnapshot;
			confirmDeleteId = null;
			notice = 'Resume deleted.';
			await invalidateAll();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not delete that resume';
		} finally {
			busyId = null;
		}
	}

	async function undoDelete() {
		if (!deletedSnapshot) return;
		errorMsg = '';
		try {
			const res = await fetch('/api/v1/resumes', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'restore-deleted', snapshot: deletedSnapshot })
			});
			if (!res.ok) throw new Error('Could not restore that resume');
			deletedSnapshot = null;
			notice = 'Resume restored.';
			await invalidateAll();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Could not restore that resume';
		}
	}

	async function importFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		errorMsg = '';
		notice = '';
		try {
			if (file.size > 500_000) throw new Error('Import file is too large (max 500 KB).');
			const jsonText = await file.text();
			const res = await fetch('/api/v1/resumes', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action: 'import', jsonText })
			});
			const data = (await res.json().catch(() => ({}))) as { resumes?: unknown[] };
			if (!res.ok) throw new Error('Could not import that file. Check the JSON backup format.');
			notice = `Imported ${data.resumes?.length ?? 0} resume${data.resumes?.length === 1 ? '' : 's'}.`;
			await invalidateAll();
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Import failed';
		}
	}

	function openShare(resume: LibraryResume) {
		shareTarget = { id: resume.id, title: resume.title };
		shareOpen = true;
	}

	const totalPages = $derived(Math.max(1, Math.ceil(data.total / 12)));
	const isFiltered = $derived(
		Boolean(data.filters.q || data.filters.company !== 'all' || data.filters.sort !== 'recent')
	);
</script>

<svelte:head>
	<title>Resumes · Proofline</title>
</svelte:head>

<div class="space-y-4">
	<PageHeader
		title="Resumes"
		subtitle="Tailored resume versions for every application — edit, version, export to PDF, or share a private link."
	>
		{#snippet actions()}
			<input
				bind:this={fileInput}
				type="file"
				accept=".json,application/json"
				class="hidden"
				onchange={importFile}
				aria-label="Import resume JSON"
			/>
			<Button variant="secondary" onclick={() => fileInput?.click()}>
				<Upload class="size-3.5" />
				Import JSON
			</Button>
			<Button
				variant="secondary"
				pending={creating === 'starter'}
				onclick={() => createResume(false)}
			>
				<FilePlus2 class="size-3.5" />
				Starter
			</Button>
			<Button variant="primary" pending={creating === 'blank'} onclick={() => createResume(true)}>
				<FilePlus2 class="size-3.5" />
				New Resume
			</Button>
		{/snippet}
	</PageHeader>

	{#if notice}
		<div
			class="flex flex-wrap items-center justify-between gap-2 border border-[var(--status-positive-border)] bg-[var(--status-positive-bg)] px-3 py-2 text-[12.5px] font-medium text-[var(--status-positive-fg)]"
			role="status"
		>
			<span>{notice}</span>
			{#if deletedSnapshot}
				<Button size="sm" variant="secondary" onclick={undoDelete}>
					<Undo2 class="size-3.5" />
					Undo delete
				</Button>
			{/if}
		</div>
	{/if}
	{#if errorMsg}
		<p
			class="border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3 py-2 text-[12.5px] font-medium text-[var(--status-critical-fg)]"
			role="alert"
		>
			{errorMsg}
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		<div class="min-w-[200px] flex-1">
			<Input
				type="search"
				value={queryDraft}
				oninput={(e: Event) => onSearchInput((e.currentTarget as HTMLInputElement).value)}
				placeholder="Search title, company, tags, name…"
				aria-label="Search resumes"
				leadingIcon={undefined}
			/>
		</div>
		<Select
			value={data.filters.company}
			options={[
				{ value: 'all', label: 'All companies' },
				...data.companies.map((c) => ({ value: c, label: c }))
			]}
			onValueChange={(v: string) => void goto(filterUrl({ company: v }))}
			ariaLabel="Filter by company"
			class="w-[180px]"
		/>
		<Select
			value={data.filters.sort}
			options={[
				{ value: 'recent', label: 'Recently updated' },
				{ value: 'alpha', label: 'Title A–Z' }
			]}
			onValueChange={(v: string) => void goto(filterUrl({ sort: v }))}
			ariaLabel="Sort resumes"
			class="w-[180px]"
		/>
		<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
			{data.total} resume{data.total === 1 ? '' : 's'}
		</span>
	</div>

	{#if data.resumes.length === 0}
		<EmptyState
			title={isFiltered ? 'No resumes match your filters' : 'No resumes yet'}
			description={
				isFiltered
					? 'Try a different search, company, or sort order.'
					: 'Create a blank resume or start from your tailored starter version.'
			}
		>
			{#snippet action()}
				{#if isFiltered}
					<Button variant="secondary" onclick={() => void goto('/resumes')}>Reset filters</Button>
				{:else}
					<Button
						variant="primary"
						pending={creating === 'blank'}
						onclick={() => createResume(true)}
					>
						<FilePlus2 class="size-3.5" />
						New Resume
					</Button>
					<Button
						variant="secondary"
						pending={creating === 'starter'}
						onclick={() => createResume(false)}
					>
						Start from Starter
					</Button>
				{/if}
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
			{#each data.resumes as resume (resume.id)}
				<article
					class="flex flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] shadow-[var(--shadow-sm)]"
				>
					<div class="block bg-[var(--bg-subtle)] p-3 pb-0" aria-hidden="true">
						{#if resume.content && resume.style}
							<div class="[&_div]:!rounded-none">
								<ResumeThumb content={resume.content} style={resume.style} class="aspect-[16/10]" />
							</div>
						{:else}
							<div
								class="flex aspect-[210/297] w-full items-center justify-center border border-[var(--border-hairline)] bg-white px-6 text-center"
							>
								<div>
									<p class="font-serif text-lg text-neutral-800">{resume.name ?? resume.title}</p>
									<p class="mt-1 text-xs text-muted-foreground">{resume.role ?? ''}</p>
								</div>
							</div>
						{/if}
					</div>

					<div class="flex flex-1 flex-col gap-1.5 p-3.5">
						<div class="flex items-start justify-between gap-2">
							<a
								href={`/resumes/${resume.id}`}
								class="min-w-0 truncate text-[14px] font-semibold text-[var(--text-primary)] hover:underline"
								title={resume.title}
							>
								{resume.title}
							</a>
							<StatusBadge tone="brand">{templateLabel(resume.tpl)}</StatusBadge>
						</div>
						<p class="truncate text-[12px] text-[var(--text-secondary)]">
							{[resume.name, resume.role].filter(Boolean).join(' · ') || 'No headline yet'}
						</p>
						<div
							class="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[var(--text-muted)]"
						>
							{#if resume.company}
								<StatusBadge>{resume.company}</StatusBadge>
							{/if}
							{#if resume.tags}
								<span class="truncate">{resume.tags}</span>
							{/if}
							<span class="ml-auto tabular-nums">{formatUpdated(resume.updatedAt)}</span>
						</div>

						<div class="mt-auto flex flex-wrap items-center gap-1.5 pt-2.5">
							<Button
								size="sm"
								variant="primary"
								onclick={() => void goto(`/resumes/${resume.id}`)}
							>
								<FolderOpen class="size-3.5" />
								Open
							</Button>
							<Button
								size="sm"
								variant="secondary"
								onclick={() => downloadPdf(resume)}
								aria-label="Download PDF for {resume.title}"
							>
								<FileDown class="size-3.5" />
								PDF
							</Button>
							<Button
								size="sm"
								variant="secondary"
								onclick={() => openShare(resume)}
								aria-label="Share {resume.title}"
							>
								<Share2 class="size-3.5" />
								Share
							</Button>
							<Button
								size="sm"
								variant="ghost"
								disabled={busyId === resume.id}
								onclick={() => void duplicateResume(resume)}
								aria-label="Duplicate {resume.title}"
								title="Duplicate"
							>
								<Copy class="size-3.5" />
							</Button>
							<Button
								size="sm"
								variant="ghost"
								disabled={busyId === resume.id}
								onclick={() => void downloadBackup(resume)}
								aria-label="Download JSON backup of {resume.title}"
								title="Backup JSON"
							>
								<Download class="size-3.5" />
							</Button>
							{#if confirmDeleteId === resume.id}
								<span class="inline-flex items-center gap-1">
									<Button
										size="sm"
										variant="danger"
										disabled={busyId === resume.id}
										onclick={() => void deleteResume(resume)}
									>
										<Trash2 class="size-3.5" />
										Confirm delete
									</Button>
									<Button size="sm" variant="ghost" onclick={() => (confirmDeleteId = null)}>
										Cancel
									</Button>
								</span>
							{:else}
								<Button
									size="sm"
									variant="ghost"
									onclick={() => (confirmDeleteId = resume.id)}
									aria-label="Delete {resume.title}"
									title="Delete"
									class="text-[var(--status-critical-fg)]"
								>
									<Trash2 class="size-3.5" />
								</Button>
							{/if}
						</div>
					</div>
				</article>
			{/each}
		</div>

		{#if totalPages > 1}
			<nav class="flex items-center justify-between" aria-label="Resume library pages">
				<span class="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
					Page {page.url.searchParams.get('page') ?? '1'} of {totalPages}
				</span>
				<div class="flex gap-2">
					{#if data.page > 1}
						<Button
							variant="secondary"
							size="sm"
							onclick={() => void goto(filterUrl({ page: data.page - 1 }))}
						>
							Previous
						</Button>
					{/if}
					{#if data.page < totalPages}
						<Button
							variant="secondary"
							size="sm"
							onclick={() => void goto(filterUrl({ page: data.page + 1 }))}
						>
							Next
						</Button>
					{/if}
				</div>
			</nav>
		{/if}
	{/if}
</div>

{#if shareTarget}
	<ShareDialog bind:open={shareOpen} resumeId={shareTarget.id} resumeTitle={shareTarget.title} />
{/if}
