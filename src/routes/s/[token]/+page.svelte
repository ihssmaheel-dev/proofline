<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { BrandMark, Button, Input } from '#lib/components/ui';
	import ResumeSheet from '#lib/components/resume/ResumeSheet.svelte';
	import { buildResumePdfBaseName } from '#lib/resume/format';
	import { Download, Lock, Printer, ShieldAlert } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let unlocking = $state(false);
	let triggeredAutoDownload = $state(false);

	const downloadHref = $derived(`/s/${encodeURIComponent(page.params.token ?? '')}/download`);

	let stageEl = $state<HTMLDivElement | null>(null);
	let scale = $state(1);
	$effect(() => {
		if (!stageEl) return;
		const update = () => {
			if (stageEl) scale = Math.min(1, stageEl.clientWidth / 794);
		};
		update();
		const obs = new ResizeObserver(update);
		obs.observe(stageEl);
		return () => obs.disconnect();
	});

	onMount(() => {
		let cleanupPrint: (() => void) | undefined;
		if (data.state === 'active') {
			const activeResume = data.resume;
			let titleBeforePrint = '';
			const onBeforePrint = () => {
				titleBeforePrint = document.title;
				document.title = buildResumePdfBaseName({
					name: activeResume.content.name,
					role: activeResume.content.role,
					title: activeResume.title
				});
			};
			const onAfterPrint = () => {
				if (titleBeforePrint) document.title = titleBeforePrint;
			};
			window.addEventListener('beforeprint', onBeforePrint);
			window.addEventListener('afterprint', onAfterPrint);
			cleanupPrint = () => {
				window.removeEventListener('beforeprint', onBeforePrint);
				window.removeEventListener('afterprint', onAfterPrint);
			};
		}

		if (data.state === 'active' && data.autoDownload && !triggeredAutoDownload) {
			triggeredAutoDownload = true;
			const a = document.createElement('a');
			a.href = downloadHref;
			a.download = '';
			document.body.appendChild(a);
			a.click();
			a.remove();
		}

		return cleanupPrint;
	});
</script>

<svelte:head>
	<meta name="robots" content="noindex, nofollow" />
	<title>
		{data.state === 'active'
			? `${data.resume.content.name || data.resume.title} · Shared Resume · Proofline`
			: 'Shared Resume · Proofline'}
	</title>
</svelte:head>

<div class="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)]">
	<header
		class="print-hide flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-raised)] px-6 py-3"
	>
		<span class="inline-flex items-center gap-2.5">
			<span
				class="inline-flex size-[26px] items-center justify-center rounded-[var(--radius-xs)] bg-[var(--brand)] text-[var(--brand-fg)]"
			>
				<BrandMark class="size-4" />
			</span>
			<span class="text-[15px] font-semibold tracking-tight">Proofline</span>
			<span class="text-[12px] text-[var(--text-muted)]">shared resume</span>
		</span>
		{#if data.state === 'active'}
			<div class="flex items-center gap-2">
				<Button
					type="button"
					variant="secondary"
					size="sm"
					onclick={() => window.print()}
					class="gap-1.5"
				>
					<Printer class="size-3.5" />
					Print
				</Button>
				<a
					href={downloadHref}
					class="inline-flex h-7 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-transparent bg-[var(--brand)] px-2.5 text-[12px] font-medium text-[var(--brand-fg)] shadow-[var(--shadow-sm)] transition hover:bg-[var(--brand-hover)]"
				>
					<Download class="size-3.5" />
					Download PDF
				</a>
			</div>
		{/if}
	</header>

	{#if data.state === 'active'}
		<main class="print-stage mx-auto w-full max-w-[880px] px-4 py-8 pb-20">
			<div
				bind:this={stageEl}
				class="relative mx-auto"
				style="width: {scale < 1 ? `${794 * scale}px` : '794px'}; max-width: 100%;"
			>
				<div
					class="resume-scale-inner {scale < 1 ? 'absolute top-0 left-0 origin-top-left' : ''}"
					style="transform: scale({scale}); width: {scale < 1 ? '794px' : '100%'};"
				>
					<ResumeSheet
						content={data.resume.content}
						style={data.resume.style}
						interactive={false}
					/>
				</div>
			</div>
			<p class="print-hide mt-6 text-center text-[11px] text-[var(--text-muted)]">
				Shared via Proofline · {data.label}
			</p>
		</main>
	{:else if data.state === 'locked'}
		<main class="mx-auto flex min-h-[70dvh] w-full max-w-sm items-center px-4">
			<div
				class="w-full rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-6 shadow-[var(--shadow-md)]"
			>
				<span
					class="inline-flex size-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]"
				>
					<Lock class="size-4.5" />
				</span>
				<h1 class="mt-3 text-[16px] font-semibold">This resume is passcode-protected</h1>
				<p class="mt-1 text-[12.5px] text-[var(--text-secondary)]">
					Enter the passcode shared with you to view
					{#if data.title}<strong class="text-[var(--text-primary)]">{data.title}</strong>{/if}.
				</p>
				{#if form?.error}
					<p
						class="mt-3 border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3 py-2 text-[12px] font-medium text-[var(--status-critical-fg)]"
						role="alert"
					>
						{form.error}
					</p>
				{/if}
				<form
					method="POST"
					action="?/unlock"
					class="mt-4 space-y-3"
					use:enhance={() => {
						unlocking = true;
						return async ({ update }) => {
							await update();
							unlocking = false;
						};
					}}
				>
					<Input
						type="password"
						name="passcode"
						placeholder="Passcode"
						autocomplete="current-password"
						required
						aria-label="Passcode"
					/>
					<Button
						type="submit"
						variant="primary"
						class="w-full"
						pending={unlocking}
						disabled={unlocking}
					>
						<Lock class="size-3.5" />
						{unlocking ? 'Unlocking…' : 'Unlock resume'}
					</Button>
				</form>
			</div>
		</main>
	{:else}
		<main class="mx-auto flex min-h-[70dvh] w-full max-w-sm items-center px-4">
			<div
				class="w-full rounded-[var(--radius-panel)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-6 text-center shadow-[var(--shadow-md)]"
			>
				<span
					class="inline-flex size-10 items-center justify-center rounded-full bg-[var(--status-critical-bg)] text-[var(--status-critical-fg)]"
				>
					<ShieldAlert class="size-4.5" />
				</span>
				<h1 class="mt-3 text-[16px] font-semibold">
					{data.state === 'not_found'
						? 'Link not found'
						: data.state === 'revoked'
							? 'This link was turned off'
							: 'This link has expired'}
				</h1>
				<p class="mt-1 text-[12.5px] text-[var(--text-secondary)]">
					{#if data.state === 'not_found'}
						This shared resume link does not exist or was removed.
					{:else if data.state === 'revoked'}
						The owner disabled “{data.label}”. Ask them for a fresh link if you still need it.
					{:else}
						“The link {data.label}” is past its expiry date. Ask the owner for a fresh link.
					{/if}
				</p>
			</div>
		</main>
	{/if}
</div>
