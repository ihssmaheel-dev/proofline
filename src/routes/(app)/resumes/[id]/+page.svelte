<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { Button } from '#lib/components/ui';
	import EditorPane from '#lib/components/resume/EditorPane.svelte';
	import ResumeSheet from '#lib/components/resume/ResumeSheet.svelte';
	import ShareDialog from '#lib/components/resume/ShareDialog.svelte';
	import VersionDrawer from '#lib/components/resume/VersionDrawer.svelte';
	import { buildResumePdfFilename, cleanFilenamePart } from '#lib/resume/format';
	import { computeSnapshotHash } from '#lib/resume/hash';
	import { resumeToPlainText } from '#lib/resume/plain-text';
	import { normalizeResumeSnapshot, type ResumeSnapshot } from '#lib/resume/schema';
	import type { PageMetrics } from '#lib/resume/types';
	import {
		ChevronLeft,
		Copy,
		Download,
		Eye,
		FileDown,
		History,
		PenLine,
		Printer,
		Share2,
		Undo2
	} from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	function cloneSnapshot(snap: ResumeSnapshot): ResumeSnapshot {
		return JSON.parse(JSON.stringify(snap)) as ResumeSnapshot;
	}

	function extractSnapshot(): ResumeSnapshot {
		return normalizeResumeSnapshot(
			cloneSnapshot({
				title: data.resume.title,
				company: data.resume.company,
				tags: data.resume.tags,
				content: data.resume.content,
				style: data.resume.style
			})
		);
	}

	let snapshot = $state<ResumeSnapshot>(untrack(() => extractSnapshot()));
	let activeTab = $state<'content' | 'design' | 'sections'>('content');
	let viewMode = $state<'preview' | 'text'>('preview');
	let mobilePane = $state<'edit' | 'preview'>('edit');
	let zoom = $state<'fit' | '0.85' | '1'>('fit');
	let saveState = $state<'saved' | 'dirty' | 'saving' | 'offline' | 'conflict'>('saved');
	let downloadingPdf = $state(false);
	let lastSavedHash = $state<string>(untrack(() => data.resume.contentHash));
	let resumeVersion = $state<number>(untrack(() => data.resume.version));
	let lastSyncedKey = $state<string>(untrack(() => `${data.resume.id}:${data.resume.updatedAt}`));

	let past = $state<string[]>([]);
	let undoDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	let pendingUndoBase: string | null = null;

	let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
	let stageEl = $state<HTMLElement | null>(null);
	let stageWidth = $state(720);

	let historyOpen = $state(false);
	let shareOpen = $state(false);
	let pageMetrics = $state<PageMetrics | null>(null);
	let notice = $state('');
	let errorMsg = $state('');

	$effect(() => {
		const key = `${data.resume.id}:${data.resume.updatedAt}`;
		if (key !== lastSyncedKey) {
			lastSyncedKey = key;
			snapshot = extractSnapshot();
			lastSavedHash = data.resume.contentHash;
			resumeVersion = data.resume.version;
			saveState = 'saved';
			past = [];
			pendingUndoBase = null;
		}
	});

	const plainText = $derived(
		viewMode === 'text' ? resumeToPlainText(snapshot.content, snapshot.style) : ''
	);

	const computedScale = $derived.by(() => {
		if (typeof window !== 'undefined' && window.innerWidth <= 960) return 1;
		if (zoom === 'fit') {
			const avail = Math.max(300, stageWidth - 64);
			return Math.min(1, Math.max(0.55, avail / 794));
		}
		return parseFloat(zoom);
	});

	const saveLabel = $derived(
		saveState === 'saved'
			? 'Saved'
			: saveState === 'saving'
				? 'Saving...'
				: saveState === 'offline'
					? 'Save failed — retrying on next change'
					: saveState === 'conflict'
						? 'Changed elsewhere'
						: 'Unsaved changes'
	);

	function pushUndoPoint(serializedBefore: string) {
		if (past[past.length - 1] === serializedBefore) return;
		past = [...past.slice(-29), serializedBefore];
	}

	function handleEditorChange() {
		if (!pendingUndoBase) {
			pendingUndoBase = JSON.stringify(snapshot);
		}
		if (undoDebounceTimer) clearTimeout(undoDebounceTimer);
		undoDebounceTimer = setTimeout(() => {
			if (pendingUndoBase) {
				pushUndoPoint(pendingUndoBase);
				pendingUndoBase = null;
			}
		}, 450);

		scheduleAutosave();
	}

	function recordDiscreteUndo() {
		if (undoDebounceTimer) clearTimeout(undoDebounceTimer);
		pendingUndoBase = null;
		pushUndoPoint(JSON.stringify(snapshot));
	}

	function handleUndo(): boolean {
		const prevRaw = past[past.length - 1];
		if (!prevRaw) return false;
		past = past.slice(0, -1);
		snapshot = JSON.parse(prevRaw) as ResumeSnapshot;
		scheduleAutosave();
		return true;
	}

	function scheduleAutosave() {
		const current = cloneSnapshot(snapshot);
		const nextHash = computeSnapshotHash(current);

		if (nextHash === lastSavedHash) {
			if (saveState !== 'conflict') saveState = 'saved';
			return;
		}

		saveState = 'dirty';
		if (autosaveTimer) clearTimeout(autosaveTimer);
		autosaveTimer = setTimeout(() => void flushAutosave(false), 1500);
	}

	async function flushAutosave(keepalive = false) {
		if (autosaveTimer) {
			clearTimeout(autosaveTimer);
			autosaveTimer = null;
		}

		const payload = cloneSnapshot(snapshot);
		const nextHash = computeSnapshotHash(payload);
		if (nextHash === lastSavedHash) {
			saveState = 'saved';
			return;
		}

		saveState = 'saving';
		try {
			const res = await fetch(`/api/v1/resumes/${data.resume.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ...payload, expectedVersion: resumeVersion }),
				keepalive
			});
			if (res.status === 409) {
				saveState = 'conflict';
				return;
			}
			if (!res.ok) throw new Error('Failed to save');
			const body = (await res.json()) as { contentHash?: string; version?: number };
			lastSavedHash = body.contentHash ?? nextHash;
			if (body.version) resumeVersion = body.version;
			// More edits may have landed while the request was in flight.
			saveState =
				computeSnapshotHash(cloneSnapshot(snapshot)) === lastSavedHash ? 'saved' : 'dirty';
			if (saveState === 'dirty') scheduleAutosave();
		} catch {
			saveState = 'offline';
		}
	}

	async function reloadFromServer() {
		await invalidateAll();
	}

	async function downloadPdfNow() {
		if (downloadingPdf) return;
		downloadingPdf = true;
		errorMsg = '';
		try {
			const res = await fetch(`/api/v1/resumes/${data.resume.id}/pdf`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ snapshot })
			});
			if (!res.ok) throw new Error('Could not generate PDF');
			const blob = await res.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = buildResumePdfFilename({
				name: snapshot.content.name,
				role: snapshot.content.role,
				title: snapshot.title
			});
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'PDF download failed';
		} finally {
			downloadingPdf = false;
		}
	}

	async function saveSnapshotNow() {
		errorMsg = '';
		notice = '';
		await flushAutosave(false);
		const res = await fetch(`/api/v1/resumes/${data.resume.id}/versions`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				source: 'manual',
				label: `Saved version · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
				snapshot
			})
		});
		if (res.ok) {
			notice = 'Saved to your resume history.';
		} else {
			errorMsg = 'Could not save version.';
		}
	}

	async function duplicateCurrent() {
		errorMsg = '';
		notice = '';
		await flushAutosave(false);
		const res = await fetch('/api/v1/resumes', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action: 'duplicate', sourceId: data.resume.id })
		});
		if (!res.ok) {
			errorMsg = 'Could not duplicate resume.';
			return;
		}
		const { resume } = (await res.json()) as { resume: { id: string } };
		await goto(`/resumes/${resume.id}`);
	}

	function downloadBackup() {
		const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `${cleanFilenamePart(snapshot.title) || 'resume'}.resume.json`;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
			const target = e.target as HTMLElement | null;
			const isFormField =
				target instanceof HTMLInputElement ||
				target instanceof HTMLTextAreaElement ||
				(target instanceof HTMLElement && target.isContentEditable);
			// Let native undo work inside text fields; studio undo covers
			// structural edits (add/remove/reorder/template switches).
			if (!isFormField && handleUndo()) e.preventDefault();
		}
	}

	// Measure the stage synchronously after mount so Fit zoom never starts
	// from the placeholder width and clips the sheet.
	$effect(() => {
		if (stageEl) stageWidth = stageEl.clientWidth;
	});

	onMount(() => {
		const onVisChange = () => {
			if (document.visibilityState === 'hidden') void flushAutosave(true);
		};
		const onPageHide = () => {
			void flushAutosave(true);
		};
		let titleBeforePrint = '';
		const onBeforePrint = () => {
			titleBeforePrint = document.title;
			document.title = buildResumePdfFilename({
				name: snapshot.content.name,
				role: snapshot.content.role,
				title: snapshot.title
			}).replace(/\.pdf$/i, '');
		};
		const onAfterPrint = () => {
			if (titleBeforePrint) document.title = titleBeforePrint;
		};
		document.addEventListener('visibilitychange', onVisChange);
		window.addEventListener('pagehide', onPageHide);
		window.addEventListener('beforeprint', onBeforePrint);
		window.addEventListener('afterprint', onAfterPrint);

		let obs: ResizeObserver | null = null;
		if (stageEl) {
			const update = () => {
				if (stageEl) stageWidth = stageEl.clientWidth;
			};
			update();
			obs = new ResizeObserver(update);
			obs.observe(stageEl);
		}

		return () => {
			document.removeEventListener('visibilitychange', onVisChange);
			window.removeEventListener('pagehide', onPageHide);
			window.removeEventListener('beforeprint', onBeforePrint);
			window.removeEventListener('afterprint', onAfterPrint);
			obs?.disconnect();
		};
	});

	onDestroy(() => {
		if (autosaveTimer) clearTimeout(autosaveTimer);
		if (undoDebounceTimer) clearTimeout(undoDebounceTimer);
	});
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<svelte:head>
	<title>{snapshot.title || 'Untitled resume'} · Resumes · Proofline</title>
</svelte:head>

<div
	class="flex flex-col overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-card shadow-[var(--shadow-sm)] lg:h-[calc(100dvh-94px)]"
>
	<!-- Studio toolbar -->
	<header
		class="print-hide flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2 sm:px-4"
	>
		<div class="flex min-w-0 items-center gap-2.5">
			<Button
				variant="ghost"
				size="sm"
				onclick={() => void goto('/resumes')}
				aria-label="All resumes"
				class="gap-1 px-2 text-muted-foreground"
			>
				<ChevronLeft class="size-4" />
				<span class="hidden sm:inline">All Resumes</span>
			</Button>
			<div class="flex min-w-0 items-center gap-2.5 border-l border-border pl-3">
				<span
					class="max-w-[170px] truncate font-display text-[17px] leading-none font-semibold text-foreground sm:max-w-[220px]"
					title={snapshot.title || 'Untitled resume'}
				>
					{snapshot.title || 'Untitled resume'}
				</span>
				<span
					class="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap text-muted-foreground"
				>
					<span
						class="size-1.5 {saveState === 'saved'
							? 'bg-[var(--status-positive-fg)]'
							: saveState === 'offline' || saveState === 'conflict'
								? 'bg-[var(--status-critical-fg)]'
								: 'bg-[var(--status-warning-fg)]'}"
					></span>
					{saveLabel}
				</span>
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-2">
			<div
				class="inline-flex border border-border bg-secondary p-0.5 lg:hidden"
				role="group"
				aria-label="Editor pane"
			>
				<button
					type="button"
					aria-pressed={mobilePane === 'edit'}
					onclick={() => (mobilePane = 'edit')}
					class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold transition {mobilePane ===
					'edit'
						? 'bg-card text-foreground shadow-[var(--shadow-sm)]'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<PenLine class="size-3.5" />
					Edit
				</button>
				<button
					type="button"
					aria-pressed={mobilePane === 'preview'}
					onclick={() => (mobilePane = 'preview')}
					class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold transition {mobilePane ===
					'preview'
						? 'bg-card text-foreground shadow-[var(--shadow-sm)]'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					<Eye class="size-3.5" />
					Preview
				</button>
			</div>

			<div
				class="inline-flex border border-border bg-secondary p-0.5"
				role="group"
				aria-label="View mode"
			>
				<button
					type="button"
					aria-pressed={viewMode === 'preview'}
					onclick={() => (viewMode = 'preview')}
					class="px-2.5 py-1 text-xs font-semibold transition {viewMode === 'preview'
						? 'bg-card text-foreground shadow-[var(--shadow-sm)]'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Document
				</button>
				<button
					type="button"
					aria-pressed={viewMode === 'text'}
					onclick={() => (viewMode = 'text')}
					class="px-2.5 py-1 text-xs font-semibold transition {viewMode === 'text'
						? 'bg-card text-foreground shadow-[var(--shadow-sm)]'
						: 'text-muted-foreground hover:text-foreground'}"
				>
					Plain Text
				</button>
			</div>

			<div
				class="hidden border border-border bg-secondary p-0.5 sm:inline-flex"
				role="group"
				aria-label="Zoom"
			>
				{#each
					[
						['fit', 'Fit'],
						['0.85', '85%'],
						['1', '100%']
					] as [zVal, zLabel] (zVal)
				}
					<button
						type="button"
						aria-pressed={zoom === zVal}
						onclick={() => (zoom = zVal as 'fit' | '0.85' | '1')}
						class="px-2.5 py-1 text-xs font-semibold transition {zoom === zVal
							? 'bg-card text-foreground shadow-[var(--shadow-sm)]'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						{zLabel}
					</button>
				{/each}
			</div>
		</div>

		<div class="flex flex-wrap items-center gap-1.5">
			<div class="flex items-center gap-1 border-r border-border pr-2">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					disabled={past.length === 0}
					onclick={handleUndo}
					aria-label="Undo"
					class="gap-1"
				>
					<Undo2 class="size-3.5" />
					<span class="hidden sm:inline">Undo</span>
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onclick={() => (historyOpen = true)}
					aria-label="Saved history"
					class="gap-1.5"
				>
					<History class="size-3.5" />
					<span class="hidden sm:inline">History</span>
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onclick={() => void duplicateCurrent()}
					aria-label="Duplicate resume"
					class="gap-1.5"
					title="Duplicate"
				>
					<Copy class="size-3.5" />
					<span class="hidden sm:inline">Duplicate</span>
				</Button>
			</div>
			<Button
				type="button"
				variant="secondary"
				size="sm"
				onclick={() => (shareOpen = true)}
				aria-label="Share resume"
				class="gap-1.5 bg-card"
			>
				<Share2 class="size-3.5" />
				<span class="hidden sm:inline">Share</span>
			</Button>
			<Button
				type="button"
				variant="secondary"
				size="sm"
				onclick={() => window.print()}
				aria-label="Print resume"
				class="gap-1.5 bg-card"
				title="Print (exact preview fonts)"
			>
				<Printer class="size-3.5" />
				<span class="hidden sm:inline">Print</span>
			</Button>
			<Button
				type="button"
				variant="primary"
				size="sm"
				pending={downloadingPdf}
				disabled={downloadingPdf}
				onclick={downloadPdfNow}
				class="gap-1.5"
			>
				<FileDown class="size-3.5" />
				{downloadingPdf ? 'Preparing...' : 'Download PDF'}
			</Button>
		</div>
	</header>

	{#if saveState === 'conflict'}
		<div
			class="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-2 text-xs text-[var(--status-warning-fg)]"
			role="alert"
		>
			<span>
				This resume was changed elsewhere since you opened it. Your pending edits are still on
				screen.
			</span>
			<Button type="button" size="sm" variant="secondary" onclick={reloadFromServer}>
				Reload saved version
			</Button>
		</div>
	{/if}
	{#if notice}
		<p
			class="print-hide border-b border-border px-4 py-2 text-xs font-medium text-[var(--status-positive-fg)]"
			role="status"
		>
			{notice}
		</p>
	{/if}
	{#if errorMsg}
		<p
			class="print-hide border-b border-border px-4 py-2 text-xs font-medium text-[var(--status-critical-fg)]"
			role="alert"
		>
			{errorMsg}
		</p>
	{/if}

	<!-- Split-pane workspace -->
	<div class="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[496px_1fr] xl:grid-cols-[524px_1fr]">
		<div
			class="print-hide min-h-0 lg:h-full lg:overflow-hidden {mobilePane === 'preview'
				? 'hidden lg:block'
				: ''}"
		>
			<EditorPane bind:snapshot bind:activeTab onchange={handleEditorChange} />
		</div>

		<main
			bind:this={stageEl}
			class="print-stage min-h-[60dvh] min-w-0 flex-col items-center overflow-auto px-4 py-8 pb-16 lg:min-h-0 lg:px-8 {mobilePane ===
			'preview'
				? 'flex'
				: 'hidden lg:flex'}"
			style="background-color: #17211c; background-image: radial-gradient(rgba(239, 231, 215, 0.16) 1px, transparent 1px); background-size: 20px 20px;"
			aria-label="Resume preview"
		>
			{#if viewMode === 'preview'}
				<div
					class="print-stage relative"
					style="width: {computedScale < 1
						? `${794 * computedScale}px`
						: '100%'}; height: {computedScale < 1
						? `${(pageMetrics?.paperHeightPx ?? 1123) * computedScale}px`
						: undefined};"
				>
					<div
						class="resume-scale-inner {computedScale < 1
							? 'absolute top-0 left-0 origin-top-left'
							: ''} transition-transform duration-150"
						style="transform: scale({computedScale}); width: {computedScale < 1
							? '794px'
							: '100%'};"
					>
						<ResumeSheet
							content={snapshot.content}
							style={snapshot.style}
							showPageBreak={true}
							onPageMetrics={(m: PageMetrics) => (pageMetrics = m)}
						/>
					</div>
				</div>
			{:else}
				<pre
					class="print-hide w-full max-w-[794px] border border-border bg-card p-8 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-foreground shadow-[var(--shadow-sm)]"
					>{plainText || 'No visible resume content yet.'}</pre>
			{/if}
		</main>
	</div>

	<footer
		class="print-hide flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-4 py-2 text-[11px] text-muted-foreground"
	>
		<span class="inline-flex items-center gap-1.5">
			<span
				class="size-1.5 {saveState === 'saved'
					? 'bg-[var(--status-positive-fg)]'
					: 'bg-[var(--status-warning-fg)]'}"
			></span>
			{saveLabel} · v{resumeVersion}
		</span>
		<span class="flex items-center gap-2">
			<Button type="button" variant="ghost" size="sm" onclick={saveSnapshotNow} class="gap-1">
				<History class="size-3" />
				Save snapshot
			</Button>
			<Button type="button" variant="ghost" size="sm" onclick={downloadBackup} class="gap-1">
				<Download class="size-3" />
				Backup JSON
			</Button>
		</span>
	</footer>
</div>

<VersionDrawer
	bind:open={historyOpen}
	resumeId={data.resume.id}
	currentSnapshot={snapshot}
	onRestored={(restored: ResumeSnapshot, version?: number) => {
		recordDiscreteUndo();
		snapshot = cloneSnapshot(restored);
		lastSavedHash = computeSnapshotHash(snapshot);
		if (version) resumeVersion = version;
		saveState = 'saved';
		notice = 'Version restored.';
	}}
/>

<ShareDialog bind:open={shareOpen} resumeId={data.resume.id} resumeTitle={snapshot.title} />
