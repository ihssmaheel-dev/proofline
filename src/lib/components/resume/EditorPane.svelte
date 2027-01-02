<script lang="ts">
	import { Button, Input, Select, Textarea } from '#lib/components/ui';
	import {
		applyBoldWrap,
		findCustomSection,
		formatContactItemsSummary,
		getEffectiveSectionOrder,
		getSectionTitle,
		isCustomSectionKey,
		sanitizeContactHref
	} from '#lib/resume/format';
	import { entriesToText, parseEntriesText } from '#lib/resume/migrate';
	import {
		CONTACT_KINDS,
		DENSITIES,
		FONT_META,
		HEX_COLOR_RE,
		SWATCHES,
		TEMPLATE_META,
		type ContactKind,
		type CustomSection,
		type DensityKey,
		type FontKey,
		type ResumeSnapshot,
		type SectionKey,
		type TemplateKey,
		type TextAlignKey
	} from '#lib/resume/schema';
	import {
		AlignJustify as AlignJustifyIcon,
		AlignLeft as AlignLeftIcon,
		ArrowDown as ArrowDownIcon,
		ArrowRight as ArrowRightIcon,
		ArrowUp as ArrowUpIcon,
		Bold as BoldIcon,
		Check as CheckIcon,
		ChevronDown as ChevronDownIcon,
		Copy as CopyIcon,
		Eye as EyeIcon,
		EyeOff as EyeOffIcon,
		Link2 as Link2Icon,
		List as ListIcon,
		Maximize2 as Maximize2Icon,
		Plus as PlusIcon,
		Trash2 as Trash2Icon
	} from '@lucide/svelte';
	import { tick } from 'svelte';
	import ContactIcon from './ContactIcon.svelte';
	import SectionEditorModal from './SectionEditorModal.svelte';

	type EntrySection = 'experience' | 'projects' | 'education';

	interface Props {
		snapshot: ResumeSnapshot;
		activeTab?: 'content' | 'design' | 'sections';
		onchange: () => void;
	}

	let { snapshot = $bindable(), activeTab = $bindable('content'), onchange }: Props = $props();

	let scrollEl = $state<HTMLDivElement | null>(null);
	let modalOpen = $state(false);
	let modalSection = $state<SectionKey | null>(null);

	let openGroups = $state<string[]>(['header', 'summary', 'experience', 'projects-edu', 'custom']);
	let rawMode = $state<Record<EntrySection, boolean>>({
		experience: false,
		projects: false,
		education: false
	});
	let rawDrafts = $state<Record<EntrySection, string>>({
		experience: '',
		projects: '',
		education: ''
	});
	let hexDraft = $state<string | null>(null);

	const ALL_GROUPS = ['header', 'summary', 'experience', 'projects-edu', 'custom'];

	const QUICK_JUMP_ITEMS: Array<{ id: string; label: string }> = [
		{ id: 'header', label: 'Identity' },
		{ id: 'summary', label: 'Summary & Skills' },
		{ id: 'experience', label: 'Experience' },
		{ id: 'projects-edu', label: 'Projects & Edu' },
		{ id: 'custom', label: 'Custom' }
	];

	const CONTACT_PRESETS: Array<{ kind: ContactKind; label: string; placeholder: string }> = [
		{ kind: 'phone', label: 'Phone', placeholder: '+91 98765 43210' },
		{ kind: 'email', label: 'Email', placeholder: 'you@domain.com' },
		{ kind: 'location', label: 'Address', placeholder: 'City, Country' },
		{ kind: 'website', label: 'Website', placeholder: 'yoursite.com' },
		{ kind: 'github', label: 'GitHub', placeholder: 'github.com/username' },
		{ kind: 'linkedin', label: 'LinkedIn', placeholder: 'linkedin.com/in/username' },
		{ kind: 'x', label: 'X', placeholder: 'x.com/handle' },
		{ kind: 'custom', label: 'Custom Link', placeholder: 'Portfolio or link label' }
	];

	const CUSTOM_SECTION_PRESETS = [
		{ title: 'Certifications', layout: 'list' as const },
		{ title: 'Awards & Honors', layout: 'list' as const },
		{ title: 'Languages', layout: 'list' as const },
		{ title: 'Publications', layout: 'entries' as const },
		{ title: 'Volunteer Experience', layout: 'entries' as const },
		{ title: 'Custom Section', layout: 'text' as const }
	];

	const FONT_PAIRINGS: Array<{
		label: string;
		headingFont: FontKey;
		bodyFont: FontKey;
	}> = [
		{ label: 'Template Default', headingFont: 'template', bodyFont: 'template' },
		{ label: 'Executive Serif', headingFont: 'source-serif-4', bodyFont: 'ibm-plex-sans' },
		{ label: 'Classic Garamond', headingFont: 'eb-garamond', bodyFont: 'source-sans-3' },
		{ label: 'Harvard Formal', headingFont: 'libre-baskerville', bodyFont: 'lora' },
		{ label: 'Editorial Atelier', headingFont: 'playfair-display', bodyFont: 'manrope' },
		{ label: 'Editorial Mix', headingFont: 'instrument-serif', bodyFont: 'plus-jakarta' },
		{ label: 'Literary Monograph', headingFont: 'crimson-pro', bodyFont: 'crimson-pro' },
		{ label: 'Modern Geometric', headingFont: 'space-grotesk', bodyFont: 'inter' },
		{ label: 'Corporate Clarity', headingFont: 'public-sans', bodyFont: 'source-sans-3' },
		{ label: 'Clean Sans', headingFont: 'dm-sans', bodyFont: 'inter' }
	];

	const ENTRY_PLACEHOLDERS: Record<
		EntrySection,
		{ title: string; subtitle: string; dates: string; link?: string }
	> = {
		experience: {
			title: 'Job Title',
			subtitle: 'Company',
			dates: '2023 – Present',
			link: 'Company or project link (optional) — e.g. cognitflow.io'
		},
		projects: {
			title: 'Project Name',
			subtitle: 'Role or Highlights',
			dates: 'Year',
			link: 'Project or code link (optional) — e.g. github.com/you/project'
		},
		education: { title: 'Degree / Program', subtitle: 'School or University', dates: 'Dates' }
	};

	const LAYOUT_LABELS: Record<CustomSection['layout'], string> = {
		entries: 'Detailed Entries',
		list: 'Bullet List',
		text: 'Paragraph'
	};

	const BODY_FONTS = FONT_META.filter(
		(f) => f.id !== 'instrument-serif' && f.id !== 'playfair-display'
	);

	const orderedSections = $derived(
		getEffectiveSectionOrder(snapshot.content, snapshot.style.order)
	);

	const visibleCount = $derived(
		orderedSections.filter((s) => !snapshot.style.off.includes(s)).length
	);

	// Warn when a custom accent is so light it will be unreadable on white paper.
	const accentIsVeryLight = $derived.by(() => {
		const hex = snapshot.style.color.replace('#', '');
		if (!/^[0-9a-f]{6}$/i.test(hex)) return false;
		const r = parseInt(hex.slice(0, 2), 16) / 255;
		const g = parseInt(hex.slice(2, 4), 16) / 255;
		const b = parseInt(hex.slice(4, 6), 16) / 255;
		const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
		return luminance > 0.82;
	});

	const resolvedHeadingFontCss = $derived(
		FONT_META.find((f) => f.id === snapshot.style.headingFont)?.cssValue || 'var(--font-display)'
	);
	const resolvedBodyFontCss = $derived(
		FONT_META.find((f) => f.id === snapshot.style.bodyFont)?.cssValue || 'var(--font-sans)'
	);
	const templateOptions = $derived(
		TEMPLATE_META.map((tpl) => ({
			...tpl,
			active: snapshot.style.tpl === tpl.id
		}))
	);

	const fontPairingOptions = $derived(
		FONT_PAIRINGS.map((pair) => ({
			...pair,
			active:
				snapshot.style.headingFont === pair.headingFont && snapshot.style.bodyFont === pair.bodyFont
		}))
	);

	const sectionOutlineItems = $derived(
		orderedSections.map((sec) => ({
			sec,
			visible: !snapshot.style.off.includes(sec),
			title: getSectionTitle(snapshot.content, sec),
			status: sectionStatusSummary(sec),
			editGroup: editTargetForSection(sec)
		}))
	);

	// Kept for compatibility with SAF-era callers; the studio no longer
	// highlights fields remotely (no assistant cursor).
	export function ensureFieldVisible(field: string) {
		if (
			[
				'tpl',
				'color',
				'size',
				'lineHeight',
				'headingFont',
				'bodyFont',
				'density',
				'textAlign',
				'bullets'
			].includes(field)
		) {
			activeTab = 'design';
			return;
		}
		if (field === 'sections') {
			activeTab = 'sections';
			return;
		}
		activeTab = 'content';
		const groupMap: Record<string, string> = {
			name: 'header',
			role: 'header',
			headline: 'header',
			contact: 'header',
			summary: 'summary',
			skills: 'summary',
			experience: 'experience',
			projects: 'projects-edu',
			education: 'projects-edu'
		};
		const group = field.startsWith('custom') ? 'custom' : groupMap[field];
		if (group && !openGroups.includes(group)) {
			openGroups = [...openGroups, group];
		}
	}

	async function jumpToSection(groupId: string) {
		activeTab = 'content';
		if (!openGroups.includes(groupId)) {
			openGroups = [...openGroups, groupId];
		}
		await tick();
		const target = scrollEl?.querySelector<HTMLElement>(`[data-editor-group="${groupId}"]`);
		target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function openSectionModal(sec: SectionKey) {
		modalSection = sec;
		modalOpen = true;
	}

	function toggleAllGroups() {
		if (openGroups.length === ALL_GROUPS.length) {
			openGroups = ['header'];
		} else {
			openGroups = [...ALL_GROUPS];
		}
	}

	function syncContactSummary() {
		snapshot.content.contact = formatContactItemsSummary(snapshot.content.contactItems);
		onchange();
	}

	function addContactItem(kind: ContactKind = 'custom') {
		const isLinkDefault = kind !== 'location';
		snapshot.content.contactItems = [
			...snapshot.content.contactItems,
			{
				id: `cnt-${crypto.randomUUID().slice(0, 6)}`,
				kind,
				label: '',
				url: '',
				clickable: isLinkDefault
			}
		];
		syncContactSummary();
	}

	function removeContactItem(idx: number) {
		snapshot.content.contactItems = snapshot.content.contactItems.filter((_, i) => i !== idx);
		syncContactSummary();
	}

	function moveContactItem(idx: number, dir: -1 | 1) {
		const items = [...snapshot.content.contactItems];
		const next = idx + dir;
		if (next < 0 || next >= items.length) return;
		[items[idx], items[next]] = [items[next], items[idx]];
		snapshot.content.contactItems = items;
		syncContactSummary();
	}

	function handleContactLabelInput(idx: number) {
		const item = snapshot.content.contactItems[idx];
		if (!item) return;
		if (item.clickable && !item.url.trim()) {
			const autoHref = sanitizeContactHref('', item.kind, item.label);
			if (autoHref) item.url = autoHref;
		}
		syncContactSummary();
	}

	function setSectionTitle(key: SectionKey, nextTitle: string) {
		if (isCustomSectionKey(key)) {
			const custom = findCustomSection(snapshot.content, key);
			if (custom) custom.title = nextTitle;
		}
		snapshot.content.sectionTitles = {
			...snapshot.content.sectionTitles,
			[key]: nextTitle
		};
		onchange();
	}

	function addCustomSection(
		presetTitle = 'Custom Section',
		layout: CustomSection['layout'] = 'entries'
	) {
		const id = crypto.randomUUID().slice(0, 6);
		const newSec: CustomSection = {
			id,
			title: presetTitle,
			layout,
			text: '',
			entries:
				layout === 'entries'
					? [
							{
								id: crypto.randomUUID().slice(0, 8),
								title: '',
								subtitle: '',
								dates: '',
								url: '',
								bullets: ['']
							}
						]
					: []
		};
		snapshot.content.customSections = [...snapshot.content.customSections, newSec];
		const key: SectionKey = `custom:${id}`;
		if (!snapshot.style.order.includes(key)) {
			snapshot.style.order = [...snapshot.style.order, key];
		}
		if (!openGroups.includes('custom')) {
			openGroups = [...openGroups, 'custom'];
		}
		onchange();
	}

	function removeCustomSection(id: string) {
		const key: SectionKey = `custom:${id}`;
		snapshot.content.customSections = snapshot.content.customSections.filter((s) => s.id !== id);
		snapshot.style.order = snapshot.style.order.filter((k) => k !== key);
		snapshot.style.off = snapshot.style.off.filter((k) => k !== key);
		onchange();
	}

	function addCustomEntry(secIndex: number) {
		const sec = snapshot.content.customSections[secIndex];
		if (!sec) return;
		sec.entries = [
			...sec.entries,
			{
				id: crypto.randomUUID().slice(0, 8),
				title: '',
				subtitle: '',
				dates: '',
				url: '',
				bullets: ['']
			}
		];
		onchange();
	}

	function removeCustomEntry(secIndex: number, entryIdx: number) {
		const sec = snapshot.content.customSections[secIndex];
		if (!sec) return;
		sec.entries = sec.entries.filter((_, i) => i !== entryIdx);
		onchange();
	}

	function toggleBoldInTextarea(
		textarea: HTMLTextAreaElement,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		const res = applyBoldWrap(
			currentValue,
			textarea.selectionStart ?? currentValue.length,
			textarea.selectionEnd ?? currentValue.length
		);
		applyValue(res.nextValue);
		onchange();
		requestAnimationFrame(() => {
			textarea.focus();
			textarea.setSelectionRange(res.selStart, res.selEnd);
		});
	}

	function handleBoldKeydown(
		e: KeyboardEvent,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
			e.preventDefault();
			const target = e.currentTarget as HTMLTextAreaElement;
			toggleBoldInTextarea(target, currentValue, applyValue);
		}
	}

	function triggerBoldFromButton(
		buttonEl: HTMLElement,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		const group = buttonEl.closest('[data-bold-group]');
		const ta = group?.querySelector('textarea');
		if (!ta) return;
		toggleBoldInTextarea(ta, currentValue, applyValue);
	}

	function addEntry(section: EntrySection) {
		snapshot.content[section] = [
			...snapshot.content[section],
			{
				id: crypto.randomUUID().slice(0, 8),
				title: '',
				subtitle: '',
				dates: '',
				url: '',
				bullets: ['']
			}
		];
		onchange();
	}

	function duplicateEntry(section: EntrySection, index: number) {
		const item = snapshot.content[section][index];
		if (!item) return;
		const copy = {
			...item,
			id: crypto.randomUUID().slice(0, 8),
			bullets: [...item.bullets]
		};
		const list = [...snapshot.content[section]];
		list.splice(index + 1, 0, copy);
		snapshot.content[section] = list;
		onchange();
	}

	function removeEntry(section: EntrySection, index: number) {
		snapshot.content[section] = snapshot.content[section].filter((_, i) => i !== index);
		onchange();
	}

	function moveEntry(section: EntrySection, index: number, dir: -1 | 1) {
		const list = [...snapshot.content[section]];
		const target = index + dir;
		if (target < 0 || target >= list.length) return;
		[list[index], list[target]] = [list[target], list[index]];
		snapshot.content[section] = list;
		onchange();
	}

	function addBullet(section: EntrySection, entryIdx: number) {
		snapshot.content[section][entryIdx].bullets = [
			...snapshot.content[section][entryIdx].bullets,
			''
		];
		onchange();
	}

	function removeBullet(section: EntrySection, entryIdx: number, bulletIdx: number) {
		snapshot.content[section][entryIdx].bullets = snapshot.content[section][
			entryIdx
		].bullets.filter((_, i) => i !== bulletIdx);
		onchange();
	}

	function toggleRawMode(section: EntrySection) {
		const next = !rawMode[section];
		if (next) {
			rawDrafts[section] = entriesToText(snapshot.content[section]);
		} else {
			snapshot.content[section] = parseEntriesText(
				rawDrafts[section],
				snapshot.content[section].map((e) => e.id)
			);
			onchange();
		}
		rawMode[section] = next;
	}

	function handleRawInput(section: EntrySection) {
		snapshot.content[section] = parseEntriesText(
			rawDrafts[section],
			snapshot.content[section].map((e) => e.id)
		);
		onchange();
	}

	function moveSection(index: number, dir: -1 | 1) {
		const order = [...orderedSections];
		const target = index + dir;
		if (target < 0 || target >= order.length) return;
		[order[index], order[target]] = [order[target], order[index]];
		snapshot.style.order = order;
		onchange();
	}

	function toggleSection(sec: SectionKey, enabled: boolean) {
		if (enabled) {
			snapshot.style.off = snapshot.style.off.filter((s) => s !== sec);
		} else if (!snapshot.style.off.includes(sec)) {
			snapshot.style.off = [...snapshot.style.off, sec];
		}
		onchange();
	}

	function setTemplate(tpl: TemplateKey) {
		snapshot.style.tpl = tpl;
		onchange();
	}

	function setFontPairing(headingFont: FontKey, bodyFont: FontKey) {
		snapshot.style.headingFont = headingFont;
		snapshot.style.bodyFont = bodyFont;
		onchange();
	}

	function setDensity(density: DensityKey) {
		snapshot.style.density = density;
		onchange();
	}

	function setTextAlign(align: TextAlignKey) {
		snapshot.style.textAlign = align;
		onchange();
	}

	function setBullets(enabled: boolean) {
		snapshot.style.bullets = enabled;
		onchange();
	}

	function setColor(color: string) {
		snapshot.style.color = color;
		hexDraft = null;
		onchange();
	}

	function handleCustomHexInput(raw: string) {
		hexDraft = raw;
		const normalized = raw.trim().startsWith('#') ? raw.trim() : `#${raw.trim()}`;
		if (HEX_COLOR_RE.test(normalized)) {
			snapshot.style.color = normalized.toUpperCase();
			hexDraft = null;
			onchange();
		}
	}

	function setCustomSectionLayout(sec: CustomSection, nextLayout: string) {
		if (nextLayout === 'entries' || nextLayout === 'list' || nextLayout === 'text') {
			sec.layout = nextLayout;
			onchange();
		}
	}

	function sectionStatusSummary(sec: SectionKey): string {
		if (snapshot.style.off.includes(sec)) return 'Hidden';
		if (sec === 'summary') return snapshot.content.summary.trim() ? 'Filled' : 'Empty';
		if (sec === 'skills') return snapshot.content.skills.trim() ? 'Filled' : 'Empty';
		if (sec === 'experience' || sec === 'projects' || sec === 'education') {
			const count = snapshot.content[sec].length;
			return count === 0 ? 'Empty' : `${count} ${count === 1 ? 'item' : 'items'}`;
		}
		const custom = findCustomSection(snapshot.content, sec);
		if (!custom) return 'Empty';
		if (custom.layout === 'entries') {
			return custom.entries.length === 0
				? 'Custom · Empty'
				: `Custom · ${custom.entries.length} ${custom.entries.length === 1 ? 'item' : 'items'}`;
		}
		return custom.text.trim() ? 'Custom · Filled' : 'Custom · Empty';
	}

	function editTargetForSection(sec: SectionKey): string {
		if (sec === 'summary' || sec === 'skills') return 'summary';
		if (sec === 'experience') return 'experience';
		if (sec === 'projects' || sec === 'education') return 'projects-edu';
		return 'custom';
	}

	// Formerly used to highlight fields targeted by the SAF assistant cursor;
	// kept as a no-op so section markup stays unchanged.
	function isHit(_field: string): string {
		void _field;
		return '';
	}

	function toggleGroup(group: string) {
		openGroups = openGroups.includes(group)
			? openGroups.filter((g) => g !== group)
			: [...openGroups, group];
	}

	function formatKindLabel(kind: ContactKind): string {
		const map: Record<ContactKind, string> = {
			email: 'Email',
			phone: 'Phone',
			location: 'Address',
			website: 'Website',
			github: 'GitHub',
			linkedin: 'LinkedIn',
			x: 'X',
			custom: 'Other'
		};
		return map[kind];
	}

	function placeholderForKind(kind: ContactKind): string {
		return CONTACT_PRESETS.find((p) => p.kind === kind)?.placeholder ?? 'Contact detail';
	}

	function placeholderForLinkUrl(kind: ContactKind): string {
		if (kind === 'email') return 'you@example.com';
		if (kind === 'phone') return '+1 555 234 5678';
		if (kind === 'github') return 'https://github.com/yourname';
		if (kind === 'linkedin') return 'https://linkedin.com/in/yourname';
		return 'https://yourwebsite.com';
	}
</script>

{#snippet entryEditor(section: EntrySection)}
	<div class="space-y-3" data-field={section}>
		<div class="flex flex-wrap items-center justify-between gap-2 pb-1">
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<span
					class="shrink-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
				>
					Section Title
				</span>
				<Input
					value={getSectionTitle(snapshot.content, section)}
					oninput={(e: Event) =>
						setSectionTitle(section, (e.currentTarget as HTMLInputElement).value)
					}
					aria-label="{section} section title"
					class="h-7 max-w-[165px] border-0 border-b border-border bg-transparent px-1 text-xs font-semibold shadow-none focus-visible:border-primary focus-visible:ring-0"
				/>
			</div>
			<div class="flex items-center gap-1">
				<Button
					type="button"
					variant="ghost"
					size="sm"
					onclick={() => openSectionModal(section)}
					title="Write in larger view"
					aria-label="Expand {section} editor"
					class="size-7 text-muted-foreground hover:text-primary"
				>
					<Maximize2Icon class="size-3.5" />
				</Button>
				<button
					type="button"
					onclick={() => toggleRawMode(section)}
					class="border border-border bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/30 hover:text-foreground"
				>
					{rawMode[section] ? 'Cards' : 'Quick Edit'}
				</button>
				{#if !rawMode[section]}
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onclick={() => addEntry(section)}
						class="h-7 gap-1 bg-card px-2.5 text-[11px] font-semibold text-primary hover:bg-[var(--accent-soft)]"
					>
						<PlusIcon class="size-3" />
						Add
					</Button>
				{/if}
			</div>
		</div>

		{#if rawMode[section]}
			<div class="space-y-1.5">
				<Textarea
					rows={section === 'experience' ? 8 : 5}
					bind:value={rawDrafts[section]}
					oninput={() => handleRawInput(section)}
					placeholder="Job Title | Company | 2023 – Present&#10;- Write a highlight here"
					class="bg-[var(--bg-subtle)]/70 text-xs leading-relaxed focus:bg-card {isHit(section)}"
				/>
				<p class="text-[11px] text-muted-foreground">
					Tip: Put Title | Company | Dates on one line, then start highlights with a dash (-).
				</p>
			</div>
		{:else if snapshot.content[section].length === 0}
			<div
				class="border border-dashed border-border bg-[var(--bg-subtle)]/70 px-4 py-5 text-center"
			>
				<p class="text-xs text-muted-foreground">
					No {getSectionTitle(snapshot.content, section).toLowerCase()} items yet.
				</p>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					onclick={() => addEntry(section)}
					class="mt-2.5 gap-1 bg-card"
				>
					<PlusIcon class="size-3" />
					Add Entry
				</Button>
			</div>
		{:else}
			<div class="space-y-3">
				{#each snapshot.content[section] as entry, idx (entry.id)}
					<div
						class="space-y-2.5 border border-l-2 border-border border-l-primary/70 bg-card p-3.5 transition {isHit(
							section
						)}"
					>
						<div class="flex items-center justify-between gap-2">
							<div class="flex min-w-0 items-center gap-2">
								<span
									class="inline-flex h-5 min-w-5 items-center justify-center bg-secondary px-1.5 text-[11px] font-semibold text-foreground tabular-nums"
								>
									{idx + 1}
								</span>
								<span class="truncate text-xs font-medium text-muted-foreground">
									{entry.title.trim() || ENTRY_PLACEHOLDERS[section].title}
									{#if entry.subtitle.trim()}
										· {entry.subtitle}
									{/if}
								</span>
							</div>
							<div class="flex shrink-0 items-center gap-0.5">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={idx === 0}
									onclick={() => moveEntry(section, idx, -1)}
									aria-label="Move entry up"
								>
									<ArrowUpIcon class="size-3" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									disabled={idx === snapshot.content[section].length - 1}
									onclick={() => moveEntry(section, idx, 1)}
									aria-label="Move entry down"
								>
									<ArrowDownIcon class="size-3" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onclick={() => duplicateEntry(section, idx)}
									aria-label="Duplicate entry"
									title="Duplicate entry"
								>
									<CopyIcon class="size-3" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onclick={() => removeEntry(section, idx)}
									class="text-muted-foreground hover:bg-[var(--status-critical-bg)] hover:text-[var(--status-critical-fg)]"
									aria-label="Delete entry"
								>
									<Trash2Icon class="size-3" />
								</Button>
							</div>
						</div>

						<div class="space-y-2">
							<Input
								bind:value={entry.title}
								oninput={onchange}
								placeholder={ENTRY_PLACEHOLDERS[section].title}
								class="h-8 bg-[var(--bg-subtle)]/60 text-xs font-semibold focus:bg-card"
							/>
							<div class="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_145px]">
								<Input
									bind:value={entry.subtitle}
									oninput={onchange}
									placeholder={ENTRY_PLACEHOLDERS[section].subtitle}
									class="h-8 bg-[var(--bg-subtle)]/60 text-xs focus:bg-card"
								/>
								<Input
									bind:value={entry.dates}
									oninput={onchange}
									placeholder={ENTRY_PLACEHOLDERS[section].dates}
									class="h-8 bg-[var(--bg-subtle)]/60 text-xs focus:bg-card"
								/>
							</div>
							{#if section === 'experience' || section === 'projects'}
								<div class="relative">
									<Link2Icon
										class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
										aria-hidden="true"
									/>
									<Input
										type="url"
										bind:value={entry.url}
										oninput={onchange}
										placeholder={ENTRY_PLACEHOLDERS[section].link}
										aria-label="{section === 'projects' ? 'Project' : 'Experience'} entry {idx +
										1} link (optional)"
										class="h-8 bg-[var(--bg-subtle)]/60 pl-8 text-xs focus:bg-card"
									/>
								</div>
							{/if}
						</div>

						<div class="space-y-1.5 border-t border-border/60 pt-2">
							{#each
								entry.bullets.map(
									(_item, bulletIndex) => bulletIndex
								) as bIdx (`${entry.id}-b-${bIdx}`)
							}
								<div class="group flex items-start gap-1.5" data-bold-group>
									<span class="mt-2.5 text-[11px] text-primary/60 select-none">•</span>
									<Textarea
										rows={2}
										bind:value={entry.bullets[bIdx]}
										oninput={onchange}
										onkeydown={(e: KeyboardEvent) =>
											handleBoldKeydown(e, entry.bullets[bIdx] ?? '', (next) => {
												entry.bullets[bIdx] = next;
											})
										}
										placeholder="Write an achievement or responsibility..."
										class="min-h-8 flex-1 resize-y bg-[var(--bg-subtle)]/60 py-1.5 text-xs leading-snug focus:bg-card"
									/>
									<div class="flex shrink-0 items-center gap-0.5 pt-1">
										<Button
											type="button"
											variant="ghost"
											size="sm"
											title="Bold selected text"
											aria-label="Bold bullet text"
											onclick={(e: MouseEvent) =>
												triggerBoldFromButton(
													e.currentTarget as HTMLElement,
													entry.bullets[bIdx] ?? '',
													(next) => {
														entry.bullets[bIdx] = next;
													}
												)
											}
										>
											<BoldIcon class="size-3" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onclick={() => removeBullet(section, idx, bIdx)}
											class="text-muted-foreground hover:text-[var(--status-critical-fg)]"
											aria-label="Remove bullet"
										>
											<Trash2Icon class="size-3" />
										</Button>
									</div>
								</div>
							{/each}

							<div class="flex items-center justify-between pt-1">
								<button
									type="button"
									onclick={() => addBullet(section, idx)}
									class="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold text-primary transition hover:bg-[var(--accent-soft)]"
								>
									<PlusIcon class="size-3" />
									Add line
								</button>
							</div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/snippet}

<aside class="flex h-full flex-col border-r border-border bg-card">
	<div class="flex min-h-0 flex-1 flex-col">
		<!-- Tab strip -->
		<div class="shrink-0 border-b border-border bg-card px-5">
			<div
				class="grid h-11 w-full grid-cols-3 gap-0 bg-transparent"
				role="tablist"
				aria-label="Resume editor"
			>
				{#each
					[
						['content', 'Content'],
						['design', 'Style'],
						['sections', 'Sections']
					] as [tabValue, tabLabel] (tabValue)
				}
					<button
						type="button"
						role="tab"
						aria-selected={activeTab === tabValue}
						onclick={() => (activeTab = tabValue as typeof activeTab)}
						class="h-11 border-b-2 bg-transparent text-[13px] font-semibold shadow-none transition hover:text-foreground {activeTab ===
						tabValue
							? 'border-primary text-primary'
							: 'border-transparent text-muted-foreground'}"
					>
						{tabLabel}
					</button>
				{/each}
			</div>
		</div>

		{#if activeTab === 'content'}
			<!-- Quick Section Navigator -->
			<div
				class="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-[var(--bg-raised)] px-4 py-2"
			>
				<div class="flex flex-wrap items-center gap-1">
					{#each QUICK_JUMP_ITEMS as item (item.id)}
						<button
							type="button"
							onclick={() => {
								void jumpToSection(item.id);
							}}
							class="border border-transparent px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition hover:border-border hover:bg-card hover:text-foreground"
						>
							{item.label}
						</button>
					{/each}
				</div>
				<button
					type="button"
					onclick={toggleAllGroups}
					class="shrink-0 text-[11px] font-medium text-primary hover:underline"
				>
					{openGroups.length === ALL_GROUPS.length ? 'Collapse' : 'Expand all'}
				</button>
			</div>
		{/if}

		<div bind:this={scrollEl} class="min-h-0 flex-1 overflow-y-auto bg-[var(--bg-raised)]">
			{#if activeTab === 'content'}
				<div>
					<!-- Compact Always-Visible File Bar -->
					<div class="border-b border-border bg-[var(--bg-subtle)]/80 px-5 py-3.5">
						<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
							<label class="block space-y-1">
								<span
									class="block text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
								>
									Resume Name
								</span>
								<Input
									data-field="title"
									bind:value={snapshot.title}
									oninput={onchange}
									class="h-8 bg-card text-xs font-medium {isHit('title')}"
								/>
							</label>
							<label class="block space-y-1">
								<span
									class="block text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
								>
									Company (Optional)
								</span>
								<Input
									data-field="company"
									bind:value={snapshot.company}
									oninput={onchange}
									placeholder="e.g. Acme, General"
									class="h-8 bg-card text-xs {isHit('company')}"
								/>
							</label>
						</div>
						<label class="mt-2.5 block space-y-1">
							<span
								class="block text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
							>
								Folders or Keywords
							</span>
							<Input
								data-field="tags"
								bind:value={snapshot.tags}
								oninput={onchange}
								placeholder="product, management, remote"
								class="h-8 bg-card text-xs {isHit('tags')}"
							/>
						</label>
					</div>

					<!-- Full-Bleed Architectural Sections -->
					<div class="divide-y divide-border bg-card">
						<div data-editor-group="header" class="border-0 px-5">
							<button
								type="button"
								onclick={() => toggleGroup('header')}
								aria-expanded={openGroups.includes('header')}
								class="flex w-full items-center justify-between py-3.5 text-left text-[13px] font-semibold text-foreground hover:no-underline"
							>
								Name, Title & Contact Details
								<ChevronDownIcon
									class="size-4 shrink-0 text-muted-foreground transition-transform {openGroups.includes(
										'header'
									)
										? 'rotate-180'
										: ''}"
								/>
							</button>
							{#if openGroups.includes('header')}
								<div class="space-y-4 pt-1 pb-5">
									<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
										<label class="block space-y-1">
											<span class="text-xs font-semibold text-muted-foreground">Full Name</span>
											<Input
												data-field="name"
												bind:value={snapshot.content.name}
												oninput={onchange}
												class="h-9 bg-[var(--bg-subtle)]/70 font-medium focus:bg-card {isHit(
													'name'
												)}"
											/>
										</label>
										<label class="block space-y-1">
											<span class="text-xs font-semibold text-muted-foreground">
												Role or Headline
											</span>
											<Input
												data-field="role"
												bind:value={snapshot.content.role}
												oninput={onchange}
												class="h-9 bg-[var(--bg-subtle)]/70 focus:bg-card {isHit('role')}"
											/>
										</label>
									</div>

									<div class="space-y-2.5 border-t border-border/70 pt-3.5" data-field="contact">
										<div class="flex flex-wrap items-center justify-between gap-2">
											<span class="text-xs font-semibold text-muted-foreground">
												Contact Information
											</span>
											<span class="text-[11px] text-muted-foreground">
												Turn on Link to make clickable
											</span>
										</div>

										<div class="flex flex-wrap gap-1.5">
											{#each CONTACT_PRESETS as preset (preset.kind)}
												<button
													type="button"
													onclick={() => addContactItem(preset.kind)}
													class="inline-flex items-center gap-1.5 border border-border bg-[var(--bg-raised)] px-2 py-1 text-[11px] font-medium text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]"
												>
													<ContactIcon kind={preset.kind} class="size-3 text-primary/80" />
													<span>{preset.label}</span>
												</button>
											{/each}
										</div>

										{#if snapshot.content.contactItems.length === 0}
											<p
												class="border border-dashed border-border bg-[var(--bg-subtle)]/70 p-3.5 text-center text-xs text-muted-foreground"
											>
												Add your phone, email, website, GitHub, LinkedIn, or address above.
											</p>
										{:else}
											<div class="divide-y divide-border border border-border bg-card">
												{#each snapshot.content.contactItems as item, idx (item.id)}
													<div class="p-2 {isHit('contact')}">
														<div class="flex flex-wrap items-center gap-1.5">
															<Select
																value={item.kind}
																options={CONTACT_KINDS.map((k) => ({
																	value: k,
																	label: formatKindLabel(k)
																}))}
																onValueChange={(nextKind) => {
																	item.kind = nextKind as ContactKind;
																	if (item.kind === 'location') item.clickable = false;
																	else if (!item.url.trim()) {
																		item.clickable = true;
																		item.url = sanitizeContactHref('', item.kind, item.label) ?? '';
																	}
																	syncContactSummary();
																}}
																ariaLabel="Contact type"
																size="sm"
																class="h-8 w-[108px] shrink-0 px-2 text-[11px] font-semibold"
															/>

															<Input
																bind:value={item.label}
																oninput={() => handleContactLabelInput(idx)}
																aria-label="{formatKindLabel(item.kind)} value"
																placeholder={placeholderForKind(item.kind)}
																class="h-8 min-w-[150px] flex-1 basis-40 border-transparent bg-transparent px-1.5 text-xs shadow-none focus-visible:border-primary focus-visible:bg-[var(--bg-raised)]/40 focus-visible:ring-0"
															/>

															<div class="flex shrink-0 items-center gap-0.5">
																<button
																	type="button"
																	title={
																		item.clickable
																			? 'Clickable link enabled (click to turn off)'
																			: 'Make clickable link'
																	}
																	aria-label="Toggle clickable link"
																	aria-pressed={item.clickable}
																	onclick={() => {
																		item.clickable = !item.clickable;
																		if (item.clickable && !item.url.trim()) {
																			item.url =
																				sanitizeContactHref('', item.kind, item.label) ?? '';
																		}
																		syncContactSummary();
																	}}
																	class="inline-flex h-7 items-center gap-1 border px-1.5 text-[10px] font-semibold transition {item.clickable
																		? 'border-primary bg-[var(--accent-soft)] text-primary'
																		: 'border-border bg-muted text-muted-foreground hover:text-foreground'}"
																>
																	<Link2Icon class="size-3" />
																	Link
																</button>
																<Button
																	type="button"
																	variant="ghost"
																	size="sm"
																	disabled={idx === 0}
																	onclick={() => moveContactItem(idx, -1)}
																	aria-label="Move contact up"
																>
																	<ArrowUpIcon class="size-3" />
																</Button>
																<Button
																	type="button"
																	variant="ghost"
																	size="sm"
																	disabled={idx === snapshot.content.contactItems.length - 1}
																	onclick={() => moveContactItem(idx, 1)}
																	aria-label="Move contact down"
																>
																	<ArrowDownIcon class="size-3" />
																</Button>
																<Button
																	type="button"
																	variant="ghost"
																	size="sm"
																	onclick={() => removeContactItem(idx)}
																	aria-label="Remove contact"
																	class="text-muted-foreground hover:text-[var(--status-critical-fg)]"
																>
																	<Trash2Icon class="size-3" />
																</Button>
															</div>
														</div>

														{#if item.clickable}
															<div
																class="mt-1.5 flex items-center gap-2 border-t border-border/50 pt-1.5"
															>
																<span
																	class="shrink-0 text-[10px] font-semibold text-muted-foreground"
																>
																	Link target
																</span>
																<Input
																	bind:value={item.url}
																	oninput={syncContactSummary}
																	placeholder={placeholderForLinkUrl(item.kind)}
																	class="h-7 flex-1 border-border/60 bg-[var(--bg-subtle)]/60 text-[11px] focus:bg-card"
																/>
															</div>
														{/if}
													</div>
												{/each}
											</div>
										{/if}
									</div>
								</div>
							{/if}
						</div>

						<div data-editor-group="summary" class="border-0 px-5">
							<button
								type="button"
								onclick={() => toggleGroup('summary')}
								aria-expanded={openGroups.includes('summary')}
								class="flex w-full items-center justify-between py-3.5 text-left text-[13px] font-semibold text-foreground hover:no-underline"
							>
								Summary & Skills
								<ChevronDownIcon
									class="size-4 shrink-0 text-muted-foreground transition-transform {openGroups.includes(
										'summary'
									)
										? 'rotate-180'
										: ''}"
								/>
							</button>
							{#if openGroups.includes('summary')}
								<div class="space-y-5 pt-1 pb-5">
									<div class="space-y-2" data-bold-group>
										<div class="flex items-center justify-between gap-2">
											<Input
												value={getSectionTitle(snapshot.content, 'summary')}
												oninput={(e: Event) =>
													setSectionTitle('summary', (e.currentTarget as HTMLInputElement).value)
												}
												aria-label="Summary section title"
												class="h-7 max-w-[180px] border-0 border-b border-border bg-transparent px-1 text-xs font-semibold shadow-none focus-visible:border-primary focus-visible:ring-0"
											/>
											<div class="flex items-center gap-1">
												<Button
													type="button"
													variant="ghost"
													size="sm"
													onclick={() => openSectionModal('summary')}
													title="Write in larger view"
													aria-label="Expand summary editor"
													class="size-7 text-muted-foreground hover:text-primary"
												>
													<Maximize2Icon class="size-3.5" />
												</Button>
												<button
													type="button"
													onclick={(e: MouseEvent) =>
														triggerBoldFromButton(
															e.currentTarget as HTMLElement,
															snapshot.content.summary,
															(next) => {
																snapshot.content.summary = next;
															}
														)
													}
													class="inline-flex items-center gap-1 border border-border bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)]"
													title="Highlight words and click to make bold"
												>
													<BoldIcon class="size-3" />
													Bold
												</button>
											</div>
										</div>
										<Textarea
											data-field="summary"
											rows={4}
											bind:value={snapshot.content.summary}
											oninput={onchange}
											onkeydown={(e: KeyboardEvent) =>
												handleBoldKeydown(e, snapshot.content.summary, (next) => {
													snapshot.content.summary = next;
												})
											}
											placeholder="Write a short overview of your background and strengths..."
											class="bg-[var(--bg-subtle)]/70 text-xs leading-relaxed focus:bg-card {isHit(
												'summary'
											)}"
										/>
									</div>

									<div class="space-y-2 border-t border-border/70 pt-4" data-bold-group>
										<div class="flex items-center justify-between gap-2">
											<Input
												value={getSectionTitle(snapshot.content, 'skills')}
												oninput={(e: Event) =>
													setSectionTitle('skills', (e.currentTarget as HTMLInputElement).value)
												}
												aria-label="Skills section title"
												class="h-7 max-w-[180px] border-0 border-b border-border bg-transparent px-1 text-xs font-semibold shadow-none focus-visible:border-primary focus-visible:ring-0"
											/>
											<div class="flex items-center gap-1">
												<Button
													type="button"
													variant="ghost"
													size="sm"
													onclick={() => openSectionModal('skills')}
													title="Write in larger view"
													aria-label="Expand skills editor"
													class="size-7 text-muted-foreground hover:text-primary"
												>
													<Maximize2Icon class="size-3.5" />
												</Button>
												<button
													type="button"
													onclick={(e: MouseEvent) =>
														triggerBoldFromButton(
															e.currentTarget as HTMLElement,
															snapshot.content.skills,
															(next) => {
																snapshot.content.skills = next;
															}
														)
													}
													class="inline-flex items-center gap-1 border border-border bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)]"
													title="Highlight words and click to make bold"
												>
													<BoldIcon class="size-3" />
													Bold
												</button>
											</div>
										</div>
										<Textarea
											data-field="skills"
											rows={4}
											bind:value={snapshot.content.skills}
											oninput={onchange}
											onkeydown={(e: KeyboardEvent) =>
												handleBoldKeydown(e, snapshot.content.skills, (next) => {
													snapshot.content.skills = next;
												})
											}
											placeholder="Group skills by line (for example, Languages: English, Spanish)"
											class="bg-[var(--bg-subtle)]/70 text-xs leading-relaxed focus:bg-card {isHit(
												'skills'
											)}"
										/>
									</div>
								</div>
							{/if}
						</div>

						<div data-editor-group="experience" class="border-0 px-5">
							<button
								type="button"
								onclick={() => toggleGroup('experience')}
								aria-expanded={openGroups.includes('experience')}
								class="flex w-full items-center justify-between py-3.5 text-left text-[13px] font-semibold text-foreground hover:no-underline"
							>
								Experience ({snapshot.content.experience.length})
								<ChevronDownIcon
									class="size-4 shrink-0 text-muted-foreground transition-transform {openGroups.includes(
										'experience'
									)
										? 'rotate-180'
										: ''}"
								/>
							</button>
							{#if openGroups.includes('experience')}
								<div class="pt-1 pb-5">
									{@render entryEditor('experience')}
								</div>
							{/if}
						</div>

						<div data-editor-group="projects-edu" class="border-0 px-5">
							<button
								type="button"
								onclick={() => toggleGroup('projects-edu')}
								aria-expanded={openGroups.includes('projects-edu')}
								class="flex w-full items-center justify-between py-3.5 text-left text-[13px] font-semibold text-foreground hover:no-underline"
							>
								Projects & Education ({snapshot.content.projects.length +
									snapshot.content.education.length})
								<ChevronDownIcon
									class="size-4 shrink-0 text-muted-foreground transition-transform {openGroups.includes(
										'projects-edu'
									)
										? 'rotate-180'
										: ''}"
								/>
							</button>
							{#if openGroups.includes('projects-edu')}
								<div class="space-y-5 pt-1 pb-5">
									{@render entryEditor('projects')}
									<div class="h-px bg-border"></div>
									{@render entryEditor('education')}
								</div>
							{/if}
						</div>

						<div data-editor-group="custom" class="border-0 border-b border-border px-5">
							<button
								type="button"
								onclick={() => toggleGroup('custom')}
								aria-expanded={openGroups.includes('custom')}
								class="flex w-full items-center justify-between py-3.5 text-left text-[13px] font-semibold text-foreground hover:no-underline"
							>
								Custom Sections ({snapshot.content.customSections.length})
								<ChevronDownIcon
									class="size-4 shrink-0 text-muted-foreground transition-transform {openGroups.includes(
										'custom'
									)
										? 'rotate-180'
										: ''}"
								/>
							</button>
							{#if openGroups.includes('custom')}
								<div class="space-y-3.5 pt-1 pb-5" data-field="custom">
									<div class="flex flex-wrap gap-1.5">
										{#each CUSTOM_SECTION_PRESETS as preset (preset.title)}
											<button
												type="button"
												onclick={() => addCustomSection(preset.title, preset.layout)}
												class="inline-flex items-center gap-1 border border-border bg-[var(--bg-raised)] px-2.5 py-1 text-[11px] font-medium text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)] hover:text-[var(--text-primary)]"
											>
												<PlusIcon class="size-2.5" aria-hidden="true" />{preset.title}
											</button>
										{/each}
									</div>

									{#if snapshot.content.customSections.length === 0}
										<p
											class="border border-dashed border-border bg-[var(--bg-subtle)]/70 p-4 text-center text-xs text-muted-foreground"
										>
											Add Certifications, Awards, Languages, Publications, or any custom block.
										</p>
									{:else}
										<div class="space-y-3">
											{#each snapshot.content.customSections as cSec, sIdx (cSec.id)}
												<div
													class="space-y-3 border border-l-2 border-border border-l-primary/70 bg-card p-3.5 {isHit(
														'custom'
													)}"
													data-bold-group
												>
													<div class="flex flex-wrap items-center gap-2">
														<Input
															value={cSec.title}
															oninput={(e: Event) =>
																setSectionTitle(
																	`custom:${cSec.id}`,
																	(e.currentTarget as HTMLInputElement).value
																)
															}
															placeholder="Section Heading"
															class="h-8 min-w-[140px] flex-1 bg-[var(--bg-subtle)]/70 text-xs font-semibold focus:bg-card"
														/>
														<Select
															value={cSec.layout}
															options={[
																{ value: 'entries', label: LAYOUT_LABELS.entries },
																{ value: 'list', label: LAYOUT_LABELS.list },
																{ value: 'text', label: LAYOUT_LABELS.text }
															]}
															onValueChange={(nextLayout: string) =>
																setCustomSectionLayout(cSec, nextLayout)
															}
															ariaLabel="Section layout style"
															size="sm"
															class="h-8 w-[135px] shrink-0 text-[11px] font-medium"
														/>
														<Button
															type="button"
															variant="ghost"
															size="sm"
															onclick={() => openSectionModal(`custom:${cSec.id}`)}
															title="Write in larger view"
															aria-label="Expand {cSec.title} editor"
															class="text-muted-foreground hover:text-primary"
														>
															<Maximize2Icon class="size-3.5" />
														</Button>
														<Button
															type="button"
															variant="ghost"
															size="sm"
															onclick={() => removeCustomSection(cSec.id)}
															class="text-muted-foreground hover:text-[var(--status-critical-fg)]"
															aria-label="Delete custom section"
														>
															<Trash2Icon class="size-3.5" />
														</Button>
													</div>

													{#if cSec.layout === 'entries'}
														<div class="space-y-2.5">
															{#each cSec.entries as cEntry, eIdx (cEntry.id)}
																<div
																	class="space-y-2 border border-border/80 bg-[var(--bg-subtle)]/60 p-2.5"
																>
																	<div class="flex items-center justify-between">
																		<span
																			class="text-[11px] font-semibold text-muted-foreground tabular-nums"
																		>
																			#{eIdx + 1}
																		</span>
																		<Button
																			type="button"
																			variant="ghost"
																			size="sm"
																			onclick={() => removeCustomEntry(sIdx, eIdx)}
																			aria-label="Remove item"
																		>
																			<Trash2Icon class="size-3" />
																		</Button>
																	</div>
																	<Input
																		bind:value={cEntry.title}
																		oninput={onchange}
																		placeholder="Title (e.g. Award or Certification)"
																		class="h-8 bg-card text-xs font-medium"
																	/>
																	<div class="grid grid-cols-2 gap-1.5">
																		<Input
																			bind:value={cEntry.subtitle}
																			oninput={onchange}
																			placeholder="Issuer or Organization"
																			class="h-8 bg-card text-xs"
																		/>
																		<Input
																			bind:value={cEntry.dates}
																			oninput={onchange}
																			placeholder="Year or Date"
																			class="h-8 bg-card text-xs"
																		/>
																	</div>
																	<div class="relative">
																		<Link2Icon
																			class="pointer-events-none absolute top-1/2 left-2.5 size-3 -translate-y-1/2 text-muted-foreground"
																			aria-hidden="true"
																		/>
																		<Input
																			type="url"
																			bind:value={cEntry.url}
																			oninput={onchange}
																			placeholder="Reference link (optional)"
																			aria-label="Custom section item {eIdx + 1} link (optional)"
																			class="h-8 bg-card pl-7 text-xs"
																		/>
																	</div>
																	<Textarea
																		rows={2}
																		value={cEntry.bullets.join('\n')}
																		oninput={(e: Event) => {
																			cEntry.bullets = (
																				e.currentTarget as HTMLTextAreaElement
																			).value.split('\n');
																			onchange();
																		}}
																		placeholder="Write one highlight per line..."
																		class="bg-card text-xs"
																	/>
																</div>
															{/each}
															<Button
																type="button"
																variant="secondary"
																size="sm"
																onclick={() => addCustomEntry(sIdx)}
																class="w-full gap-1 bg-card"
															>
																<PlusIcon class="size-3" />
																Add Item
															</Button>
														</div>
													{:else}
														<div class="space-y-1.5">
															<div class="flex justify-end">
																<button
																	type="button"
																	onclick={(e: MouseEvent) =>
																		triggerBoldFromButton(
																			e.currentTarget as HTMLElement,
																			cSec.text,
																			(next) => {
																				cSec.text = next;
																			}
																		)
																	}
																	class="inline-flex items-center gap-1 border border-border bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)]"
																>
																	<BoldIcon class="size-3" />
																	Bold
																</button>
															</div>
															<Textarea
																rows={3}
																bind:value={cSec.text}
																oninput={onchange}
																onkeydown={(e: KeyboardEvent) =>
																	handleBoldKeydown(e, cSec.text, (next) => {
																		cSec.text = next;
																	})
																}
																placeholder={
																	cSec.layout === 'list'
																		? 'Write one item per line...'
																		: 'Write paragraph details here...'
																}
																class="bg-[var(--bg-subtle)]/70 text-xs leading-relaxed focus:bg-card"
															/>
														</div>
													{/if}
												</div>
											{/each}
										</div>
									{/if}
								</div>
							{/if}
						</div>
					</div>
				</div>
			{/if}

			<!-- STYLE TAB -->
			{#if activeTab === 'design'}
				<div class="divide-y divide-border bg-card">
					<!-- 1. Template Name Selector (No Visual Previews) -->
					<div class="p-5">
						<div class="mb-3 flex items-baseline justify-between">
							<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
								Page Template
							</h4>
							<span class="text-[11px] font-semibold text-primary">
								{TEMPLATE_META.find((t) => t.id === snapshot.style.tpl)?.name ?? 'Atelier'}
							</span>
						</div>
						<div class="grid grid-cols-2 gap-2 sm:grid-cols-3" data-field="tpl">
							{#each templateOptions as tpl (tpl.id)}
								<button
									type="button"
									aria-pressed={tpl.active}
									onclick={() => setTemplate(tpl.id)}
									class="relative flex items-center justify-between gap-2 border px-3 py-2 text-left transition {tpl.active
										? 'border-l-3 border-primary bg-[var(--accent-soft)] text-primary'
										: 'border-border bg-[var(--bg-raised)] text-foreground hover:border-foreground/35 hover:bg-card'} {isHit(
										'tpl'
									)}"
								>
									<span class="truncate text-[13px] leading-tight font-semibold">{tpl.name}</span>
									{#if tpl.active}
										<CheckIcon class="size-3.5 shrink-0 text-primary" aria-hidden="true" />
									{/if}
								</button>
							{/each}
						</div>
					</div>

					<!-- 2. Typography -->
					<div class="space-y-4 p-5">
						<div class="flex items-baseline justify-between">
							<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
								Typography
							</h4>
							<span class="text-[11px] text-muted-foreground">Mix heading & body type</span>
						</div>

						<div class="border border-border bg-[var(--bg-raised)] px-4 py-3">
							<p
								class="truncate text-lg leading-tight font-semibold text-foreground"
								style="font-family: {resolvedHeadingFontCss};"
							>
								{snapshot.content.name.trim() || 'Alex Morgan'}
							</p>
							<p
								class="mt-1 truncate text-xs text-muted-foreground"
								style="font-family: {resolvedBodyFontCss};"
							>
								Balanced, sharp hierarchy built for clear reading and print.
							</p>
						</div>

						<div class="space-y-1.5">
							<span class="block text-[11px] font-semibold text-muted-foreground">
								Quick Pairings
							</span>
							<div class="flex flex-wrap gap-1.5">
								{#each fontPairingOptions as pair (pair.label)}
									<button
										type="button"
										aria-pressed={pair.active}
										onclick={() => setFontPairing(pair.headingFont, pair.bodyFont)}
										class="border px-2.5 py-1 text-[11px] font-medium transition {pair.active
											? 'border-primary bg-[var(--accent-soft)] font-semibold text-primary'
											: 'border-border bg-[var(--bg-raised)] text-muted-foreground hover:border-foreground/30 hover:text-foreground'}"
									>
										{pair.label}
									</button>
								{/each}
							</div>
						</div>

						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div class="space-y-1" data-field="headingFont">
								<span
									id="heading-font-label"
									class="block text-xs font-semibold text-muted-foreground"
								>
									Heading Font
								</span>
								<Select
									value={snapshot.style.headingFont}
									options={FONT_META.map((font) => ({ value: font.id, label: font.label }))}
									onValueChange={(v) => {
										snapshot.style.headingFont = v as FontKey;
										onchange();
									}}
									ariaLabel="Heading font"
									class="h-9 w-full text-xs font-medium {isHit('headingFont')}"
								/>
							</div>

							<div class="space-y-1" data-field="bodyFont">
								<span
									id="body-font-label"
									class="block text-xs font-semibold text-muted-foreground"
								>
									Body Font
								</span>
								<Select
									value={snapshot.style.bodyFont}
									options={BODY_FONTS.map((font) => ({ value: font.id, label: font.label }))}
									onValueChange={(v) => {
										snapshot.style.bodyFont = v as FontKey;
										onchange();
									}}
									ariaLabel="Body font"
									class="h-9 w-full text-xs font-medium {isHit('bodyFont')}"
								/>
							</div>
						</div>
					</div>

					<!-- 3. Accent Ink (No Native Color Input) -->
					<div class="space-y-3 p-5">
						<div class="flex items-center justify-between">
							<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
								Ink Accent
							</h4>
							<span class="font-mono text-xs font-medium text-muted-foreground uppercase">
								{snapshot.style.color}
							</span>
						</div>
						<div class="flex flex-wrap items-center gap-2" data-field="color">
							{#each SWATCHES as swatch (swatch)}
								<button
									type="button"
									onclick={() => setColor(swatch)}
									aria-pressed={snapshot.style.color.toLowerCase() === swatch.toLowerCase()}
									aria-label="Set accent color to {swatch}"
									class="size-8 border-2 transition {snapshot.style.color.toLowerCase() ===
									swatch.toLowerCase()
										? 'scale-105 border-foreground shadow-[0_0_0_2px_rgba(23,26,28,0.12)]'
										: 'border-transparent hover:scale-105'}"
									style="background: {swatch}; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.14);"
								></button>
							{/each}
						</div>
						<div class="flex items-center gap-2 pt-1">
							<span
								class="size-7 shrink-0 border border-border"
								style="background: {snapshot.style.color};"
								aria-hidden="true"
							></span>
							<Input
								value={hexDraft ?? snapshot.style.color}
								oninput={(e: Event) =>
									handleCustomHexInput((e.currentTarget as HTMLInputElement).value)
								}
								onblur={() => (hexDraft = null)}
								maxlength={7}
								aria-label="Custom color shade"
								placeholder="#143B30"
								class="h-8 max-w-[110px] bg-[var(--bg-raised)] text-xs uppercase tabular-nums"
							/>
							<span class="text-[11px] text-muted-foreground">Custom color shade</span>
						</div>
						{#if accentIsVeryLight}
							<p class="text-[11px] font-medium text-destructive">
								Very light accent — headings and links may be hard to read on white paper. Try a
								deeper shade.
							</p>
						{/if}
					</div>

					<!-- 4. Text Flow: Justify & Bullet Markers -->
					<div class="space-y-4 p-5">
						<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
							Alignment & Bullets
						</h4>

						<div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div class="space-y-1.5" data-field="textAlign">
								<span class="block text-xs font-semibold text-muted-foreground">
									Text Alignment
								</span>
								<div class="grid grid-cols-2 gap-1 border border-border bg-secondary p-1">
									<button
										type="button"
										aria-pressed={snapshot.style.textAlign === 'left'}
										onclick={() => setTextAlign('left')}
										class="inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold transition {snapshot
											.style.textAlign === 'left'
											? 'bg-card text-foreground shadow-2xs'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<AlignLeftIcon class="size-3.5" />
										Left
									</button>
									<button
										type="button"
										aria-pressed={snapshot.style.textAlign === 'justify'}
										onclick={() => setTextAlign('justify')}
										class="inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold transition {snapshot
											.style.textAlign === 'justify'
											? 'bg-card text-foreground shadow-2xs'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<AlignJustifyIcon class="size-3.5" />
										Justify
									</button>
								</div>
							</div>

							<div class="space-y-1.5" data-field="bullets">
								<span class="block text-xs font-semibold text-muted-foreground">Bullet Points</span>
								<div class="grid grid-cols-2 gap-1 border border-border bg-secondary p-1">
									<button
										type="button"
										aria-pressed={snapshot.style.bullets !== false}
										onclick={() => setBullets(true)}
										class="inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold transition {snapshot
											.style.bullets !== false
											? 'bg-card text-foreground shadow-2xs'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<ListIcon class="size-3.5" />
										With Bullets
									</button>
									<button
										type="button"
										aria-pressed={snapshot.style.bullets === false}
										onclick={() => setBullets(false)}
										class="inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold transition {snapshot
											.style.bullets === false
											? 'bg-card text-foreground shadow-2xs'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										<AlignLeftIcon class="size-3.5" />
										No Bullets
									</button>
								</div>
							</div>
						</div>
					</div>

					<!-- 5. Proportions & Rhythm -->
					<div class="space-y-5 p-5">
						<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
							Proportions & Rhythm
						</h4>

						<div class="space-y-2.5" data-field="size">
							<div class="flex items-center justify-between text-xs font-semibold">
								<span class="text-muted-foreground">Text Size</span>
								<span
									class="bg-secondary px-2 py-0.5 text-[11px] font-semibold text-foreground tabular-nums"
								>
									{snapshot.style.size}px
								</span>
							</div>
							<input
								type="range"
								aria-label="Text size"
								value={snapshot.style.size}
								min={11}
								max={17}
								step={0.5}
								oninput={(e: Event) => {
									snapshot.style.size = (e.currentTarget as HTMLInputElement).valueAsNumber;
									onchange();
								}}
								class="w-full accent-[var(--accent)]"
							/>
							<div class="flex gap-1.5">
								{#each [12.5, 14, 15.5] as presetSize (presetSize)}
									<button
										type="button"
										aria-pressed={snapshot.style.size === presetSize}
										onclick={() => {
											snapshot.style.size = presetSize;
											onchange();
										}}
										class="border px-2 py-0.5 text-[11px] transition {snapshot.style.size ===
										presetSize
											? 'border-primary bg-[var(--accent-soft)] font-semibold text-primary'
											: 'border-border bg-[var(--bg-raised)] text-muted-foreground hover:text-foreground'}"
									>
										{presetSize === 12.5 ? 'Compact' : presetSize === 14 ? 'Standard' : 'Large'}
									</button>
								{/each}
							</div>
						</div>

						<div class="space-y-2.5 border-t border-border/60 pt-4" data-field="lineHeight">
							<div class="flex items-center justify-between text-xs font-semibold">
								<span class="text-muted-foreground">Line Spacing</span>
								<span
									class="bg-secondary px-2 py-0.5 text-[11px] font-semibold text-foreground tabular-nums"
								>
									{snapshot.style.lineHeight.toFixed(2)}×
								</span>
							</div>
							<input
								type="range"
								aria-label="Line spacing"
								value={snapshot.style.lineHeight}
								min={1.15}
								max={2.0}
								step={0.05}
								oninput={(e: Event) => {
									const v = (e.currentTarget as HTMLInputElement).valueAsNumber;
									snapshot.style.lineHeight = Math.round(v * 20) / 20;
									onchange();
								}}
								class="w-full accent-[var(--accent)]"
							/>
							<div class="flex gap-1.5">
								{#each [1.3, 1.52, 1.75] as presetLh (presetLh)}
									<button
										type="button"
										aria-pressed={Math.abs(snapshot.style.lineHeight - presetLh) < 0.03}
										onclick={() => {
											snapshot.style.lineHeight = presetLh;
											onchange();
										}}
										class="border px-2 py-0.5 text-[11px] transition {Math.abs(
											snapshot.style.lineHeight - presetLh
										) < 0.03
											? 'border-primary bg-[var(--accent-soft)] font-semibold text-primary'
											: 'border-border bg-[var(--bg-raised)] text-muted-foreground hover:text-foreground'}"
									>
										{presetLh === 1.3 ? 'Snug' : presetLh === 1.52 ? 'Balanced' : 'Open'}
									</button>
								{/each}
							</div>
						</div>

						<div class="space-y-2 border-t border-border/60 pt-4" data-field="density">
							<span class="block text-xs font-semibold text-muted-foreground">
								Page Margins & Gaps
							</span>
							<div class="grid grid-cols-3 gap-1 border border-border bg-secondary p-1">
								{#each DENSITIES as d (d)}
									<button
										type="button"
										aria-pressed={snapshot.style.density === d}
										onclick={() => setDensity(d)}
										class="py-1.5 text-xs font-semibold capitalize transition {snapshot.style
											.density === d
											? 'bg-card text-foreground shadow-2xs'
											: 'text-muted-foreground hover:text-foreground'}"
									>
										{d === 'compact' ? 'Tight' : d}
									</button>
								{/each}
							</div>
						</div>
					</div>
				</div>
			{/if}

			<!-- SECTIONS TAB -->
			{#if activeTab === 'sections'}
				<div class="divide-y divide-border bg-card">
					<div class="p-5" data-field="sections">
						<div class="mb-3 flex items-center justify-between gap-2">
							<div>
								<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
									Page Layout Outline
								</h4>
								<p class="mt-1 text-xs text-muted-foreground">
									Rename any heading, turn sections on or off, expand any section to write, or
									reorder top to bottom.
								</p>
							</div>
							<span
								class="shrink-0 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-primary"
							>
								{visibleCount}/{orderedSections.length} shown
							</span>
						</div>

						<div class="divide-y divide-border border border-border bg-card">
							{#each sectionOutlineItems as item, idx (item.sec)}
								<div
									class="flex items-center gap-2 px-3 py-2.5 transition {item.visible
										? 'bg-card'
										: 'bg-[var(--bg-subtle)]/80 opacity-65'}"
								>
									<span class="w-4 text-xs font-semibold text-muted-foreground tabular-nums">
										{idx + 1}
									</span>

									<button
										type="button"
										role="switch"
										aria-checked={item.visible}
										onclick={() => toggleSection(item.sec, !item.visible)}
										aria-label="Toggle {item.title}"
										class="inline-flex size-7 shrink-0 items-center justify-center border border-border bg-[var(--bg-raised)] text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)]"
										title={item.visible ? 'Hide section' : 'Show section'}
									>
										{#if item.visible}
											<EyeIcon class="size-3.5 text-primary" />
										{:else}
											<EyeOffIcon class="size-3.5 text-muted-foreground" />
										{/if}
									</button>

									<div class="min-w-0 flex-1">
										<Input
											value={item.title}
											oninput={(e: Event) =>
												setSectionTitle(item.sec, (e.currentTarget as HTMLInputElement).value)
											}
											aria-label="Rename section {item.sec}"
											class="h-7 border-transparent bg-transparent px-1 text-xs font-semibold shadow-none focus-visible:border-primary focus-visible:bg-[var(--bg-raised)]/50 focus-visible:ring-0"
										/>
										<span class="block px-1 text-[10px] text-muted-foreground">
											{item.status}
										</span>
									</div>

									<div class="flex shrink-0 items-center gap-1">
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onclick={() => openSectionModal(item.sec)}
											title="Write in larger view"
											aria-label="Expand {item.title} editor"
											class="text-muted-foreground hover:text-primary"
										>
											<Maximize2Icon class="size-3.5" />
										</Button>
										<button
											type="button"
											onclick={() => {
												void jumpToSection(item.editGroup);
											}}
											title="Jump to edit in Content"
											class="inline-flex h-7 items-center gap-1 border border-border bg-[var(--bg-raised)] px-2 text-[10px] font-semibold text-foreground transition hover:border-primary hover:bg-[var(--accent-soft)] hover:text-primary"
										>
											Edit
											<ArrowRightIcon class="size-2.5" />
										</button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											disabled={idx === 0}
											onclick={() => moveSection(idx, -1)}
											aria-label="Move section up"
										>
											<ArrowUpIcon class="size-3.5" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											disabled={idx === sectionOutlineItems.length - 1}
											onclick={() => moveSection(idx, 1)}
											aria-label="Move section down"
										>
											<ArrowDownIcon class="size-3.5" />
										</Button>
									</div>
								</div>
							{/each}
						</div>
					</div>

					<div class="space-y-3 p-5">
						<div>
							<h4 class="text-[11px] font-bold tracking-[0.07em] text-muted-foreground uppercase">
								Add Custom Section
							</h4>
							<p class="mt-1 text-xs text-muted-foreground">
								Insert a bespoke block anywhere on the page and edit it immediately.
							</p>
						</div>
						<div class="grid grid-cols-2 gap-2">
							{#each CUSTOM_SECTION_PRESETS as preset (preset.title)}
								<Button
									type="button"
									variant="secondary"
									size="sm"
									onclick={() => {
										addCustomSection(preset.title, preset.layout);
										void jumpToSection('custom');
									}}
									class="justify-start gap-1.5 bg-[var(--bg-raised)] text-xs font-medium hover:bg-[var(--accent-soft)]"
								>
									<PlusIcon class="size-3.5 text-primary" />
									{preset.title}
								</Button>
							{/each}
						</div>
					</div>
				</div>
			{/if}
		</div>
	</div>
</aside>

<SectionEditorModal bind:open={modalOpen} sectionKey={modalSection} bind:snapshot {onchange} />
