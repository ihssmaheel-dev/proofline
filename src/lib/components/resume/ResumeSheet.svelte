<script lang="ts">
	import {
		findCustomSection,
		formatEntryLinkLabel,
		getEffectiveSectionOrder,
		getResolvedContactItems,
		getSectionTitle,
		parseFormattedRuns,
		resolveContactItemHref,
		resolveEntryHref
	} from '#lib/resume/format';
	import {
		FONT_META,
		HEX_COLOR_RE,
		normalizeTemplate,
		type CustomSection,
		type FontKey,
		type ResumeContent,
		type ResumeEntry,
		type ResumeStyle,
		type SectionKey
	} from '#lib/resume/schema';
	import type { PageMetrics } from '#lib/resume/types';
	import '#lib/resume/fonts';
	import '#lib/resume/resume-paper.css';
	import { Link2 as Link2Icon } from '@lucide/svelte';
	import ContactIcon from './ContactIcon.svelte';

	interface Props {
		content: ResumeContent;
		style: ResumeStyle;
		showPageBreak?: boolean;
		interactive?: boolean;
		highlightedSection?: string | null;
		onPageMetrics?: (metrics: PageMetrics) => void;
		class?: string;
	}

	let {
		content,
		style,
		showPageBreak = false,
		interactive = true,
		highlightedSection = null,
		onPageMetrics,
		class: className = ''
	}: Props = $props();

	let paperEl = $state<HTMLDivElement | null>(null);
	let paperHeight = $state(0);

	const tpl = $derived(normalizeTemplate(style?.tpl));
	const safeColor = $derived(HEX_COLOR_RE.test(style?.color ?? '') ? style.color : '#143B30');
	const safeSize = $derived(Math.min(18, Math.max(11, Number(style?.size) || 14)));
	const safeLineHeight = $derived(Math.min(2.0, Math.max(1.15, Number(style?.lineHeight) || 1.52)));
	const density = $derived(
		style?.density === 'compact' || style?.density === 'airy' ? style.density : 'balanced'
	);

	function resolveFontCss(key: FontKey | undefined): string {
		if (!key || key === 'template') return '';
		return FONT_META.find((f) => f.id === key)?.cssValue ?? '';
	}

	const customHeadingFont = $derived(resolveFontCss(style?.headingFont));
	const customBodyFont = $derived(resolveFontCss(style?.bodyFont));
	const contactItems = $derived(
		getResolvedContactItems(content).map((item) => ({
			...item,
			resolvedHref: resolveContactItemHref(item)
		}))
	);

	function sectionHasContent(sec: SectionKey): boolean {
		if (sec === 'summary') return (content.summary ?? '').trim().length > 0;
		if (sec === 'skills') return (content.skills ?? '').trim().length > 0;
		if (sec === 'experience' || sec === 'projects' || sec === 'education') {
			return (content[sec] ?? []).length > 0;
		}
		const custom = findCustomSection(content, sec);
		if (!custom) return false;
		return custom.layout === 'entries'
			? (custom.entries ?? []).length > 0
			: (custom.text ?? '').trim().length > 0;
	}

	const hiddenSections = $derived(Array.isArray(style?.off) ? style.off : []);
	const visibleSections = $derived(
		getEffectiveSectionOrder(content, style?.order).filter(
			(key) => !hiddenSections.includes(key) && sectionHasContent(key)
		)
	);

	const sidebarRailSections = $derived(
		visibleSections.filter((key) => key === 'skills' || key === 'education')
	);
	const sidebarMainSections = $derived(
		visibleSections.filter((key) => key !== 'skills' && key !== 'education')
	);

	function splitLines(text: string): string[] {
		return text
			.split('\n')
			.map((l) => l.trimEnd())
			.filter((l) => l.trim().length > 0);
	}

	function splitListLines(text: string): string[] {
		return text
			.split('\n')
			.map((l) => l.trim().replace(/^(?:[-•]\s*|\*\s+)/, ''))
			.filter(Boolean);
	}

	function entryHeading(title: string, subtitle: string): string {
		return [title.trim(), subtitle.trim()].filter(Boolean).join(', ') || 'Untitled entry';
	}

	function isCompactEntry(entry: ResumeEntry): boolean {
		const nonEmpty = (entry.bullets ?? []).filter((b) => b.trim().length > 0);
		const chars = nonEmpty.reduce((sum, b) => sum + b.length, 0);
		return nonEmpty.length <= 4 && chars <= 480;
	}

	function isKeepSection(sec: SectionKey): boolean {
		if (sec === 'summary' || sec === 'skills') return (content[sec] ?? '').trim().length <= 750;
		if (sec === 'education') {
			const eds = content.education ?? [];
			return eds.length <= 2 && eds.every(isCompactEntry);
		}
		if (sec === 'experience' || sec === 'projects') {
			const entries = content[sec] ?? [];
			return entries.length === 1 && isCompactEntry(entries[0]);
		}
		const custom = findCustomSection(content, sec);
		if (!custom) return true;
		if (custom.layout !== 'entries') return (custom.text ?? '').trim().length <= 750;
		return custom.entries.length === 1 && isCompactEntry(custom.entries[0]);
	}

	const pageBreakIndices = $derived(
		showPageBreak && paperHeight > 1123
			? Array.from({ length: Math.ceil(paperHeight / 1123) - 1 }, (_, i) => i + 1)
			: []
	);

	function customFor(sec: SectionKey): CustomSection | null {
		return findCustomSection(content, sec);
	}

	$effect(() => {
		if ((!showPageBreak && !onPageMetrics) || !paperEl) {
			paperHeight = 0;
			return;
		}
		const update = () => {
			if (!paperEl) return;
			const nextHeight = paperEl.scrollHeight;
			paperHeight = nextHeight;
			onPageMetrics?.({
				// Single A4 usable-height source of truth (matches min-height + break line).
				overflowsOnePage: nextHeight > 1123,
				paperHeightPx: nextHeight,
				estimatedPages: Math.max(1, Math.ceil(nextHeight / 1123))
			});
		};
		update();
		const obs = new ResizeObserver(update);
		obs.observe(paperEl);
		return () => obs.disconnect();
	});

	function isPaperSectionHit(sec: SectionKey): boolean {
		if (!interactive || !highlightedSection) return false;
		if (highlightedSection === 'custom' && sec.startsWith('custom:')) return true;
		return highlightedSection === sec;
	}

	const isHeaderHit = $derived(
		interactive &&
			(highlightedSection === 'name' ||
				highlightedSection === 'role' ||
				highlightedSection === 'contact')
	);
</script>

{#snippet richText(text: string)}
	{#each parseFormattedRuns(text) as run, rIdx (rIdx)}
		{#if run.bold}
			<strong>{run.text}</strong>
		{:else if run.italic}
			<em>{run.text}</em>
		{:else}
			{run.text}
		{/if}
	{/each}
{/snippet}

{#snippet contactStrip(stacked: boolean)}
	{#if contactItems.length > 0}
		<div class="p-contact {stacked ? 'is-stacked' : ''}">
			{#each contactItems as item, idx (item.id)}
				{#if interactive && item.resolvedHref}
					<!-- eslint-disable svelte/no-navigation-without-resolve -->
					<a
						href={item.resolvedHref}
						target="_blank"
						rel="noopener noreferrer"
						class="contact-chip is-link"
					>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
						<ContactIcon kind={item.kind} class="contact-ico" />
						<span>{item.label}</span>
					</a>
				{:else}
					<span class="contact-chip {item.resolvedHref ? 'is-link' : ''}">
						<ContactIcon kind={item.kind} class="contact-ico" />
						<span>{item.label}</span>
					</span>
				{/if}
				{#if !stacked && idx < contactItems.length - 1}
					<span class="contact-sep" aria-hidden="true">·</span>
				{/if}
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet entryLinkRow(rawUrl: string)}
	{#if resolveEntryHref(rawUrl) && formatEntryLinkLabel(rawUrl)}
		<div class="entry-link-row">
			{#if interactive}
				<!-- eslint-disable svelte/no-navigation-without-resolve -->
				<a
					href={resolveEntryHref(rawUrl)}
					target="_blank"
					rel="noopener noreferrer"
					class="entry-link"
				>
					<Link2Icon class="entry-link-ico" aria-hidden="true" />
					<span>{formatEntryLinkLabel(rawUrl)}</span>
				</a>
				<!-- eslint-enable svelte/no-navigation-without-resolve -->
			{:else}
				<span class="entry-link">
					<Link2Icon class="entry-link-ico" aria-hidden="true" />
					<span>{formatEntryLinkLabel(rawUrl)}</span>
				</span>
			{/if}
		</div>
	{/if}
{/snippet}

{#snippet entriesList(entries: ResumeEntry[])}
	{#each entries as entry (entry.id)}
		<div class="entry {isCompactEntry(entry) ? 'entry-keep' : ''}">
			<div class="h">
				<h3>{entryHeading(entry.title, entry.subtitle)}</h3>
				{#if entry.dates.trim()}
					<span class="h-date">{entry.dates}</span>
				{/if}
			</div>
			{@render entryLinkRow(entry.url)}
			{#if entry.bullets.length > 0}
				<ul>
					{#each entry.bullets as bullet, bIdx (`${entry.id}-${bIdx}`)}
						{#if bullet.trim()}
							<li>{@render richText(bullet)}</li>
						{/if}
					{/each}
				</ul>
			{/if}
		</div>
	{/each}
{/snippet}

{#snippet sectionBlock(sec: SectionKey)}
	<section
		class="sec {isKeepSection(sec) ? 'sec-keep' : ''} {isPaperSectionHit(sec) ? 'paper-hit' : ''}"
		data-sec-id={sec}
	>
		<h2>{getSectionTitle(content, sec)}</h2>
		<div class="sec-body">
			{#if sec === 'summary' || sec === 'skills'}
				{#each splitLines(content[sec] ?? '') as line, idx (`${sec}-${idx}`)}
					<p class="p-line">{@render richText(line)}</p>
				{/each}
			{:else if sec === 'experience' || sec === 'projects' || sec === 'education'}
				{@render entriesList(content[sec] ?? [])}
			{:else if customFor(sec)}
				{#if customFor(sec)?.layout === 'entries'}
					{@render entriesList(customFor(sec)?.entries ?? [])}
				{:else if customFor(sec)?.layout === 'list'}
					<ul>
						{#each splitListLines(customFor(sec)?.text ?? '') as item, lIdx (`${sec}-l-${lIdx}`)}
							<li>{@render richText(item)}</li>
						{/each}
					</ul>
				{:else}
					{#each splitLines(customFor(sec)?.text ?? '') as line, pIdx (`${sec}-p-${pIdx}`)}
						<p class="p-line">{@render richText(line)}</p>
					{/each}
				{/if}
			{/if}
		</div>
	</section>
{/snippet}

<div class="relative {className}">
	<div
		bind:this={paperEl}
		class="resume-paper tpl-{tpl} density-{density} {style?.textAlign === 'justify'
			? 'align-justify'
			: ''} {style?.bullets === false ? 'no-bullets' : ''}"
		style="--rc: {safeColor}; font-size: {safeSize}px; --lh: {safeLineHeight}; {customHeadingFont
			? `--custom-head-font: ${customHeadingFont};`
			: ''} {customBodyFont ? `--custom-body-font: ${customBodyFont};` : ''}"
	>
		{#if tpl === 'executive' || tpl === 'horizon'}
			<header class="p-head exec-head {isHeaderHit ? 'paper-hit' : ''}">
				<div class="exec-id">
					<h1>{content.name || 'Your Name'}</h1>
					{#if content.role.trim()}
						<p class="p-role">{content.role}</p>
					{/if}
				</div>
				<div class="exec-contact">
					{@render contactStrip(true)}
				</div>
			</header>
		{:else}
			<header class="p-head {isHeaderHit ? 'paper-hit' : ''}">
				<h1>{content.name || 'Your Name'}</h1>
				{#if content.role.trim()}
					<p class="p-role">{content.role}</p>
				{/if}
				{@render contactStrip(false)}
			</header>
		{/if}

		{#if tpl === 'sidebar'}
			<div class="sidebar-grid">
				<aside class="sidebar-rail">
					{#each sidebarRailSections as sec (sec)}
						{@render sectionBlock(sec)}
					{/each}
				</aside>
				<div class="sidebar-main">
					{#each sidebarMainSections as sec (sec)}
						{@render sectionBlock(sec)}
					{/each}
				</div>
			</div>
		{:else}
			{#each visibleSections as sec (sec)}
				{@render sectionBlock(sec)}
			{/each}
		{/if}
	</div>

	{#each pageBreakIndices as pageNum (pageNum)}
		<div class="page-break-line print-hide" style="top: {pageNum * 1123}px;" aria-hidden="true">
			<span>Page {pageNum} ends here · Sections stay whole in PDF</span>
		</div>
	{/each}
</div>

<style>
	.resume-paper {
		width: 794px;
		min-height: 1123px;
		background: #ffffff;
		color: #18181b;
		padding: 50px 54px;
		box-shadow: var(--shadow-paper);
		overflow-wrap: anywhere;
		--rc: #143b30;
		--sp-sec: 19px;
		--sp-item: 11px;
		--lh: 1.52;
		--tpl-head-font: var(--font-display);
		--tpl-body-font: var(--font-sans);
		font-family: var(--custom-body-font, var(--tpl-body-font));
		line-height: var(--lh);
	}

	.resume-paper.density-compact {
		padding: 36px 44px;
		--sp-sec: 13px;
		--sp-item: 7px;
	}

	.resume-paper.density-airy {
		padding: 60px 62px;
		--sp-sec: 25px;
		--sp-item: 15px;
	}

	.resume-paper h1,
	.resume-paper h2,
	.resume-paper h3 {
		margin: 0;
		font-family: var(--custom-head-font, var(--tpl-head-font));
	}

	.resume-paper p,
	.resume-paper ul {
		margin: 0;
	}

	.resume-paper ul {
		padding-left: 18px;
		margin-top: 4px;
		list-style-type: disc;
	}

	.resume-paper li {
		margin-bottom: 3px;
	}

	.resume-paper.no-bullets ul {
		padding-left: 0;
		list-style-type: none;
	}

	.resume-paper.no-bullets li {
		margin-bottom: 4px;
	}

	.resume-paper.align-justify .p-line,
	.resume-paper.align-justify li {
		text-align: justify;
		text-justify: inter-word;
	}

	.resume-paper :global(strong) {
		font-weight: 700;
		color: #111315;
	}

	.resume-paper .entry {
		margin-bottom: var(--sp-item);
	}

	.resume-paper :is(.p-head, .sec) {
		transition:
			background-color 240ms ease,
			box-shadow 240ms ease;
	}

	.resume-paper :is(.p-head, .sec).paper-hit {
		background-color: rgba(200, 75, 49, 0.055);
		box-shadow: inset 3px 0 0 #c84b31;
		padding-left: 8px;
		margin-left: -8px;
	}

	.resume-paper .entry:last-child {
		margin-bottom: 0;
	}

	.resume-paper .h {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 14px;
	}

	.resume-paper .h-date {
		font-size: 0.86em;
		color: #57534e;
		white-space: nowrap;
		flex-shrink: 0;
	}

	.resume-paper .entry-link-row {
		margin-top: 2px;
		margin-bottom: 3px;
		line-height: 1.3;
	}

	.resume-paper .entry-link {
		display: inline-flex;
		align-items: flex-start;
		gap: 4px;
		max-width: 100%;
		font-size: 0.84em;
		color: var(--rc);
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--rc) 38%, transparent);
		text-underline-offset: 2px;
		overflow-wrap: anywhere;
		word-break: break-word;
	}

	.resume-paper .entry-link:hover {
		text-decoration-color: var(--rc);
	}

	.resume-paper :global(.entry-link-ico) {
		width: 10px;
		height: 10px;
		margin-top: 0.22em;
		flex-shrink: 0;
		opacity: 0.82;
	}

	.resume-paper .p-line {
		margin-bottom: 3px;
	}

	/* Contact Links */
	.resume-paper .p-contact {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 3px 7px;
		font-size: 0.86em;
		color: #57534e;
		margin-top: 6px;
	}

	.resume-paper .p-contact.is-stacked {
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
		margin-top: 0;
	}

	.resume-paper .contact-chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: inherit;
		text-decoration: none;
	}

	.resume-paper .contact-chip.is-link {
		color: var(--rc);
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--rc) 38%, transparent);
		text-underline-offset: 2px;
	}

	.resume-paper .contact-chip.is-link:hover {
		text-decoration-color: var(--rc);
	}

	.resume-paper :global(.contact-ico) {
		width: 11px;
		height: 11px;
		flex-shrink: 0;
		opacity: 0.78;
	}

	.resume-paper .contact-sep {
		color: #b8b0a2;
	}

	/* 1. Atelier */
	.resume-paper.tpl-atelier {
		--tpl-head-font: var(--font-display);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-atelier .p-head {
		border-bottom: 2px solid var(--rc);
		padding-bottom: 14px;
		margin-bottom: 6px;
	}
	.resume-paper.tpl-atelier h1 {
		font-size: 2.75em;
		font-weight: 400;
		line-height: 1.05;
		color: #18181b;
	}
	.resume-paper.tpl-atelier .p-role {
		font-size: 1.08em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-atelier .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-atelier h2 {
		font-family: var(--custom-head-font, var(--font-sans));
		font-size: 0.84em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--rc);
		border-bottom: 1px solid #e5e0d6;
		padding-bottom: 4px;
		margin-bottom: 9px;
	}
	.resume-paper.tpl-atelier h3 {
		font-family: var(--custom-head-font, var(--font-sans));
		font-size: 1em;
		font-weight: 700;
	}

	/* 2. Monograph */
	.resume-paper.tpl-monograph {
		--tpl-head-font: var(--font-serif);
		--tpl-body-font: var(--font-serif);
	}
	.resume-paper.tpl-monograph .p-head {
		text-align: center;
		border-bottom: 1px solid #18181b;
		padding-bottom: 14px;
		margin-bottom: 6px;
	}
	.resume-paper.tpl-monograph .p-contact {
		justify-content: center;
	}
	.resume-paper.tpl-monograph h1 {
		font-size: 2.35em;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.resume-paper.tpl-monograph .p-role {
		font-style: italic;
		font-size: 1.12em;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-monograph .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-monograph h2 {
		font-size: 1.05em;
		font-weight: 600;
		color: var(--rc);
		border-bottom: 1px solid #d6d0c4;
		padding-bottom: 3px;
		margin-bottom: 9px;
		letter-spacing: 0.02em;
	}
	.resume-paper.tpl-monograph h3 {
		font-size: 1.02em;
		font-weight: 600;
	}
	.resume-paper.tpl-monograph .h-date {
		font-style: italic;
	}

	/* 3. Swiss Grid */
	.resume-paper.tpl-swiss {
		--tpl-head-font: var(--font-swiss);
		--tpl-body-font: var(--font-swiss);
	}
	.resume-paper.tpl-swiss .p-head {
		border-left: 4px solid var(--rc);
		padding-left: 16px;
		margin-bottom: 12px;
	}
	.resume-paper.tpl-swiss h1 {
		font-size: 2.25em;
		font-weight: 700;
		letter-spacing: -0.03em;
		line-height: 1.08;
	}
	.resume-paper.tpl-swiss .p-role {
		font-size: 1.02em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-swiss .p-contact {
		font-family: var(--custom-body-font, var(--font-mono));
		font-size: 0.78em;
	}
	.resume-paper.tpl-swiss .sec {
		display: grid;
		grid-template-columns: 142px 1fr;
		gap: 18px;
		margin-top: var(--sp-sec);
		padding-top: 12px;
		border-top: 1px solid #e6e1d8;
	}
	.resume-paper.tpl-swiss h2 {
		font-family: var(--custom-head-font, var(--font-mono));
		font-size: 0.78em;
		font-weight: 500;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--rc);
		padding-top: 2px;
	}
	.resume-paper.tpl-swiss h3 {
		font-size: 0.98em;
		font-weight: 700;
	}
	.resume-paper.tpl-swiss .h-date {
		font-size: 0.8em;
	}

	/* 4. Compact */
	.resume-paper.tpl-compact {
		--tpl-head-font: var(--font-sans);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-compact .p-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		flex-wrap: wrap;
		gap: 6px;
		border-bottom: 1.5px solid #18181b;
		padding-bottom: 10px;
		margin-bottom: 4px;
	}
	.resume-paper.tpl-compact h1 {
		font-size: 1.9em;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.resume-paper.tpl-compact .p-role {
		font-size: 0.92em;
		color: var(--rc);
		font-weight: 600;
	}
	.resume-paper.tpl-compact .p-contact {
		width: 100%;
		font-size: 0.8em;
	}
	.resume-paper.tpl-compact .sec {
		margin-top: calc(var(--sp-sec) * 0.85);
	}
	.resume-paper.tpl-compact h2 {
		font-size: 0.82em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--rc);
		background: #f4f2ec;
		padding: 3px 8px;
		border-left: 3px solid var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-compact h3 {
		font-size: 0.96em;
		font-weight: 700;
	}

	/* 5. Executive */
	.resume-paper.tpl-executive {
		--tpl-head-font: var(--font-serif);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-executive .exec-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 20px;
		padding-bottom: 14px;
		border-bottom: 3px double var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-executive h1 {
		font-size: 2.3em;
		font-weight: 600;
		line-height: 1.06;
		letter-spacing: -0.015em;
	}
	.resume-paper.tpl-executive .p-role {
		font-size: 1.02em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-executive .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-executive h2 {
		font-size: 0.94em;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #18181b;
		border-bottom: 1.5px solid var(--rc);
		padding-bottom: 3px;
		margin-bottom: 9px;
	}
	.resume-paper.tpl-executive h3 {
		font-size: 1em;
		font-weight: 700;
	}

	/* 6. Split Rail Sidebar */
	.resume-paper.tpl-sidebar {
		--tpl-head-font: var(--font-swiss);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-sidebar .p-head {
		border-bottom: 2px solid var(--rc);
		padding-bottom: 12px;
		margin-bottom: 18px;
	}
	.resume-paper.tpl-sidebar h1 {
		font-size: 2.15em;
		font-weight: 700;
		letter-spacing: -0.025em;
	}
	.resume-paper.tpl-sidebar .p-role {
		font-size: 1em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-sidebar .sidebar-grid {
		display: grid;
		grid-template-columns: 215px 1fr;
		gap: 24px;
		align-items: start;
	}
	.resume-paper.tpl-sidebar .sidebar-rail {
		background: #f8f6f0;
		border-left: 3px solid var(--rc);
		padding: 14px 14px;
	}
	.resume-paper.tpl-sidebar .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-sidebar .sidebar-rail .sec:first-child,
	.resume-paper.tpl-sidebar .sidebar-main .sec:first-child {
		margin-top: 0;
	}
	.resume-paper.tpl-sidebar h2 {
		font-size: 0.8em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.09em;
		color: var(--rc);
		border-bottom: 1px solid #e0d9cb;
		padding-bottom: 3px;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-sidebar h3 {
		font-size: 0.96em;
		font-weight: 700;
	}

	/* 7. Meridian (Clean Centered Typography, No Top Border Bar) */
	.resume-paper.tpl-meridian {
		--tpl-head-font: var(--font-swiss);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-meridian .p-head {
		text-align: center;
		padding-bottom: 14px;
		border-bottom: 1.5px solid color-mix(in srgb, var(--rc) 32%, #d6d0c4);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-meridian .p-contact {
		justify-content: center;
	}
	.resume-paper.tpl-meridian h1 {
		font-size: 2.3em;
		font-weight: 700;
		letter-spacing: 0.015em;
	}
	.resume-paper.tpl-meridian .p-role {
		font-size: 0.94em;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-meridian .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-meridian h2 {
		font-size: 0.84em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.11em;
		color: var(--rc);
		margin-bottom: 8px;
		padding-bottom: 3px;
		border-bottom: 1px solid color-mix(in srgb, var(--rc) 25%, #e5e0d6);
	}
	.resume-paper.tpl-meridian h3 {
		font-size: 0.99em;
		font-weight: 700;
	}

	/* 8. Minimal */
	.resume-paper.tpl-minimal {
		--tpl-head-font: var(--font-sans);
		--tpl-body-font: var(--font-sans);
	}
	.resume-paper.tpl-minimal .p-head {
		padding-bottom: 14px;
		margin-bottom: 10px;
	}
	.resume-paper.tpl-minimal h1 {
		font-size: 2.3em;
		font-weight: 600;
		letter-spacing: -0.025em;
		line-height: 1.08;
	}
	.resume-paper.tpl-minimal .p-role {
		font-size: 1.04em;
		color: #57534e;
		margin-top: 4px;
	}
	.resume-paper.tpl-minimal .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-minimal h2 {
		font-size: 0.86em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.09em;
		color: #18181b;
		border-left: 3px solid var(--rc);
		padding-left: 9px;
		margin-bottom: 9px;
	}
	.resume-paper.tpl-minimal h3 {
		font-size: 0.98em;
		font-weight: 600;
	}

	/* 9. Harvard Formal */
	.resume-paper.tpl-harvard {
		--tpl-head-font: var(--font-baskerville);
		--tpl-body-font: var(--font-serif);
	}
	.resume-paper.tpl-harvard .p-head {
		text-align: center;
		padding-bottom: 11px;
		border-bottom: 1.5px solid var(--rc);
		margin-bottom: 4px;
	}
	.resume-paper.tpl-harvard .p-contact {
		justify-content: center;
	}
	.resume-paper.tpl-harvard h1 {
		font-size: 2.1em;
		font-weight: 700;
		letter-spacing: 0.01em;
	}
	.resume-paper.tpl-harvard .p-role {
		font-size: 0.98em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-harvard .sec {
		margin-top: calc(var(--sp-sec) * 0.9);
	}
	.resume-paper.tpl-harvard h2 {
		font-size: 0.9em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--rc);
		border-bottom: 1px solid #18181b;
		padding-bottom: 2px;
		margin-bottom: 7px;
	}
	.resume-paper.tpl-harvard h3 {
		font-size: 0.98em;
		font-weight: 700;
	}

	/* 10. Nordic Minimal */
	.resume-paper.tpl-nordic {
		--tpl-head-font: var(--font-inter);
		--tpl-body-font: var(--font-ibm);
	}
	.resume-paper.tpl-nordic .p-head {
		padding-bottom: 16px;
		border-bottom: 1px solid #dfd8ca;
		margin-bottom: 10px;
	}
	.resume-paper.tpl-nordic h1 {
		font-size: 2.15em;
		font-weight: 600;
		letter-spacing: -0.025em;
		color: #111315;
	}
	.resume-paper.tpl-nordic .p-role {
		font-size: 0.95em;
		font-weight: 500;
		letter-spacing: 0.04em;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-nordic .sec {
		margin-top: calc(var(--sp-sec) * 1.05);
	}
	.resume-paper.tpl-nordic h2 {
		font-size: 0.75em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.14em;
		color: var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-nordic h3 {
		font-size: 0.96em;
		font-weight: 600;
	}

	/* 11. Gazette Broadsheet */
	.resume-paper.tpl-gazette {
		--tpl-head-font: var(--font-source-serif);
		--tpl-body-font: var(--font-dm);
	}
	.resume-paper.tpl-gazette .p-head {
		padding-bottom: 12px;
		border-bottom: 3px double var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-gazette h1 {
		font-size: 2.45em;
		font-weight: 700;
		line-height: 1.04;
		letter-spacing: -0.015em;
	}
	.resume-paper.tpl-gazette .p-role {
		font-size: 1.02em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-gazette .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-gazette h2 {
		font-size: 0.9em;
		font-weight: 700;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: #18181b;
		padding-bottom: 3px;
		border-bottom: 1.5px solid var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-gazette h3 {
		font-size: 1em;
		font-weight: 700;
	}

	/* 12. Chrono Timeline */
	.resume-paper.tpl-chrono {
		--tpl-head-font: var(--font-dm);
		--tpl-body-font: var(--font-inter);
	}
	.resume-paper.tpl-chrono .p-head {
		padding-bottom: 13px;
		border-bottom: 1.5px solid #d6d0c4;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-chrono h1 {
		font-size: 2.2em;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.resume-paper.tpl-chrono .p-role {
		font-size: 0.98em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-chrono .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-chrono h2 {
		font-size: 0.84em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--rc);
		margin-bottom: 9px;
	}
	.resume-paper.tpl-chrono [data-sec-id='experience'] .sec-body,
	.resume-paper.tpl-chrono [data-sec-id='projects'] .sec-body {
		border-left: 1.5px solid color-mix(in srgb, var(--rc) 30%, #dfd8ca);
		padding-left: 14px;
	}
	.resume-paper.tpl-chrono [data-sec-id='experience'] .entry,
	.resume-paper.tpl-chrono [data-sec-id='projects'] .entry {
		position: relative;
	}
	.resume-paper.tpl-chrono [data-sec-id='experience'] .entry::before,
	.resume-paper.tpl-chrono [data-sec-id='projects'] .entry::before {
		content: '';
		position: absolute;
		left: -18px;
		top: 6px;
		width: 7px;
		height: 7px;
		background: var(--rc);
	}
	.resume-paper.tpl-chrono h3 {
		font-size: 0.98em;
		font-weight: 700;
	}

	/* 13. Ledger (Finance & Law) */
	.resume-paper.tpl-ledger {
		--tpl-head-font: var(--font-eb-garamond);
		--tpl-body-font: var(--font-source-sans);
	}
	.resume-paper.tpl-ledger .p-head {
		text-align: center;
		padding-bottom: 12px;
		border-bottom: 2px solid #18181b;
		box-shadow:
			0 3px 0 #ffffff,
			0 4px 0 var(--rc);
		margin-bottom: 10px;
	}
	.resume-paper.tpl-ledger .p-contact {
		justify-content: center;
	}
	.resume-paper.tpl-ledger h1 {
		font-size: 2.35em;
		font-weight: 700;
		letter-spacing: 0.01em;
	}
	.resume-paper.tpl-ledger .p-role {
		font-style: italic;
		font-size: 1.06em;
		color: var(--rc);
		margin-top: 2px;
	}
	.resume-paper.tpl-ledger .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-ledger h2 {
		font-size: 0.88em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.09em;
		color: #18181b;
		border-bottom: 1px solid var(--rc);
		padding-bottom: 3px;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-ledger h3 {
		font-size: 1em;
		font-weight: 700;
	}

	/* 14. Studio (Product & Design) */
	.resume-paper.tpl-studio {
		--tpl-head-font: var(--font-manrope);
		--tpl-body-font: var(--font-public);
	}
	.resume-paper.tpl-studio .p-head {
		border-left: 4px solid var(--rc);
		padding: 2px 0 4px 16px;
		margin-bottom: 12px;
	}
	.resume-paper.tpl-studio h1 {
		font-size: 2.25em;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.08;
	}
	.resume-paper.tpl-studio .p-role {
		font-size: 1.02em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-studio .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-studio h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 0.82em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.09em;
		color: #18181b;
		border-bottom: 1px solid #e5e0d6;
		padding-bottom: 4px;
		margin-bottom: 9px;
	}
	.resume-paper.tpl-studio h2::before {
		content: '';
		width: 6px;
		height: 6px;
		background: var(--rc);
		flex-shrink: 0;
	}
	.resume-paper.tpl-studio h3 {
		font-size: 0.98em;
		font-weight: 700;
	}

	/* 15. Folio (Curated Index Grid) */
	.resume-paper.tpl-folio {
		--tpl-head-font: var(--font-playfair);
		--tpl-body-font: var(--font-inter);
	}
	.resume-paper.tpl-folio .p-head {
		padding-bottom: 14px;
		border-bottom: 1px solid #d6d0c4;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-folio h1 {
		font-size: 2.55em;
		font-weight: 600;
		letter-spacing: -0.015em;
		line-height: 1.08;
	}
	.resume-paper.tpl-folio .p-role {
		font-family: var(--custom-body-font, var(--font-inter));
		font-size: 0.98em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-folio .sec {
		display: grid;
		grid-template-columns: 142px 1fr;
		gap: 18px;
		margin-top: var(--sp-sec);
		align-items: start;
	}
	.resume-paper.tpl-folio h2 {
		font-family: var(--custom-head-font, var(--font-inter));
		font-size: 0.78em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--rc);
		border-top: 2px solid var(--rc);
		padding-top: 6px;
	}
	.resume-paper.tpl-folio h3 {
		font-family: var(--custom-head-font, var(--font-inter));
		font-size: 0.98em;
		font-weight: 700;
	}

	/* 16. Horizon (Tinted Paper Header Band) */
	.resume-paper.tpl-horizon {
		--tpl-head-font: var(--font-dm);
		--tpl-body-font: var(--font-public);
	}
	.resume-paper.tpl-horizon .p-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 20px;
		background: color-mix(in srgb, var(--rc) 5%, #faf8f3);
		border-bottom: 1.5px solid var(--rc);
		padding: 16px 20px;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-horizon .exec-id {
		min-width: 0;
		flex: 1 1 auto;
	}
	.resume-paper.tpl-horizon .exec-contact {
		flex: 0 0 auto;
		max-width: 44%;
	}
	.resume-paper.tpl-horizon h1 {
		font-size: 2.15em;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.08;
	}
	.resume-paper.tpl-horizon .p-role {
		font-size: 0.98em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 4px;
	}
	.resume-paper.tpl-horizon .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-horizon h2 {
		font-size: 0.84em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--rc);
		padding-bottom: 4px;
		border-bottom: 1px solid #e3ddd0;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-horizon h3 {
		font-size: 0.98em;
		font-weight: 700;
	}

	/* 17. Cambridge (Academic CV) */
	.resume-paper.tpl-cambridge {
		--tpl-head-font: var(--font-crimson);
		--tpl-body-font: var(--font-source-serif);
	}
	.resume-paper.tpl-cambridge .p-head {
		padding-bottom: 12px;
		border-bottom: 2px solid var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-cambridge h1 {
		font-size: 2.5em;
		font-weight: 700;
		letter-spacing: -0.01em;
		line-height: 1.06;
	}
	.resume-paper.tpl-cambridge .p-role {
		font-style: italic;
		font-size: 1.08em;
		color: #57534e;
		margin-top: 3px;
	}
	.resume-paper.tpl-cambridge .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-cambridge h2 {
		font-size: 0.94em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.07em;
		color: var(--rc);
		border-bottom: 1px solid #d6d0c4;
		padding-bottom: 3px;
		margin-bottom: 8px;
	}
	.resume-paper.tpl-cambridge h3 {
		font-size: 1.02em;
		font-weight: 700;
	}
	.resume-paper.tpl-cambridge ul {
		list-style-type: square;
	}

	/* 18. Verve (Tech Lead) */
	.resume-paper.tpl-verve {
		--tpl-head-font: var(--font-swiss);
		--tpl-body-font: var(--font-manrope);
	}
	.resume-paper.tpl-verve .p-head {
		text-align: center;
		padding-bottom: 12px;
		border-bottom: 1.5px solid var(--rc);
		margin-bottom: 8px;
	}
	.resume-paper.tpl-verve .p-contact {
		justify-content: center;
	}
	.resume-paper.tpl-verve h1 {
		font-size: 2.2em;
		font-weight: 700;
		letter-spacing: -0.025em;
	}
	.resume-paper.tpl-verve .p-role {
		font-size: 0.98em;
		font-weight: 600;
		color: var(--rc);
		margin-top: 3px;
	}
	.resume-paper.tpl-verve .sec {
		margin-top: var(--sp-sec);
	}
	.resume-paper.tpl-verve h2 {
		display: inline-block;
		font-size: 0.8em;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--rc);
		background: #faf8f3;
		border-left: 3px solid var(--rc);
		padding: 3px 10px 3px 8px;
		margin-bottom: 9px;
	}
	.resume-paper.tpl-verve h3 {
		font-size: 0.98em;
		font-weight: 700;
	}

	.page-break-line {
		position: absolute;
		left: -18px;
		right: -18px;
		border-top: 1.5px dashed var(--stamp);
		pointer-events: none;
		z-index: 2;
		opacity: 0.78;
	}

	.page-break-line span {
		position: absolute;
		right: 0;
		top: -19px;
		font-size: 10px;
		color: var(--stamp);
		background: var(--background);
		padding: 1px 6px;
	}

	@media print {
		.resume-paper .sec.sec-keep,
		.resume-paper .entry.entry-keep {
			break-inside: avoid;
			page-break-inside: avoid;
		}
		.resume-paper .entry .h {
			break-after: avoid;
			page-break-after: avoid;
		}
		.resume-paper .entry ul > li:first-child {
			break-before: avoid;
			page-break-before: avoid;
		}
		.resume-paper .p-line,
		.resume-paper li {
			break-inside: avoid;
			page-break-inside: avoid;
			orphans: 3;
			widows: 3;
		}
		.resume-paper .sec h2 {
			break-after: avoid;
			page-break-after: avoid;
		}
		.resume-paper .sec-body > :first-child {
			break-before: avoid;
			page-break-before: avoid;
		}
		.resume-paper.tpl-swiss .sec,
		.resume-paper.tpl-folio .sec {
			display: block;
			position: relative;
			padding-left: 160px;
		}
		.resume-paper.tpl-swiss .sec > h2,
		.resume-paper.tpl-folio .sec > h2 {
			position: absolute;
			left: 0;
			top: 12px;
			width: 142px;
		}
		.resume-paper.tpl-folio .sec > h2 {
			top: 0;
		}
		.resume-paper.tpl-sidebar .sidebar-grid {
			display: flex;
			align-items: flex-start;
			gap: 24px;
		}
		.resume-paper.tpl-sidebar .sidebar-rail {
			width: 215px;
			flex: 0 0 215px;
			break-inside: avoid;
			page-break-inside: avoid;
		}
		.resume-paper.tpl-sidebar .sidebar-main {
			flex: 1 1 auto;
			min-width: 0;
		}
	}

	@media screen and (max-width: 960px) {
		.resume-paper {
			width: 100%;
			min-height: 0;
			padding: 28px 22px;
		}
		.resume-paper.tpl-swiss .sec,
		.resume-paper.tpl-folio .sec,
		.resume-paper.tpl-sidebar .sidebar-grid {
			grid-template-columns: 1fr;
			gap: 10px;
		}
		.resume-paper.tpl-executive .exec-head,
		.resume-paper.tpl-horizon .exec-head {
			flex-direction: column;
		}
		.resume-paper.tpl-executive .p-contact.is-stacked,
		.resume-paper.tpl-horizon .p-contact.is-stacked {
			align-items: flex-start;
		}
		.resume-paper.tpl-horizon .exec-contact {
			max-width: 100%;
		}
	}
</style>
