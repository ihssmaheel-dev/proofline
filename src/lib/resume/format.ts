import {
	BUILTIN_SECTIONS,
	DEFAULT_SECTION_TITLES,
	type BuiltinSectionKey,
	type ContactItem,
	type ContactKind,
	type CustomSection,
	type ResumeContent,
	type SectionKey
} from './schema';

export interface TextRun {
	text: string;
	bold: boolean;
	italic: boolean;
}

/**
 * Safely splits text supporting **bold** and *italic* markers without raw HTML interpolation.
 */
export function parseFormattedRuns(input: string): TextRun[] {
	if (!input) return [];
	const runs: TextRun[] = [];
	const pattern = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*)/g;
	let lastIndex = 0;

	for (const match of input.matchAll(pattern)) {
		const idx = match.index ?? 0;
		if (idx > lastIndex) {
			runs.push({ text: input.slice(lastIndex, idx), bold: false, italic: false });
		}
		const token = match[0];
		if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
			runs.push({ text: token.slice(2, -2), bold: true, italic: false });
		} else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
			runs.push({ text: token.slice(1, -1), bold: false, italic: true });
		} else {
			runs.push({ text: token, bold: false, italic: false });
		}
		lastIndex = idx + token.length;
	}

	if (lastIndex < input.length) {
		runs.push({ text: input.slice(lastIndex), bold: false, italic: false });
	}

	return runs.length > 0 ? runs : [{ text: input, bold: false, italic: false }];
}

export function applyBoldWrap(
	currentValue: string,
	start: number,
	end: number
): { nextValue: string; selStart: number; selEnd: number } {
	const selected = currentValue.slice(start, end);
	if (selected.startsWith('**') && selected.endsWith('**') && selected.length >= 4) {
		const inner = selected.slice(2, -2);
		return {
			nextValue: currentValue.slice(0, start) + inner + currentValue.slice(end),
			selStart: start,
			selEnd: start + inner.length
		};
	}
	if (selected.length > 0) {
		return {
			nextValue: `${currentValue.slice(0, start)}**${selected}**${currentValue.slice(end)}`,
			selStart: start + 2,
			selEnd: end + 2
		};
	}
	return {
		nextValue: `${currentValue.slice(0, start)}**bold text**${currentValue.slice(end)}`,
		selStart: start + 2,
		selEnd: start + 11
	};
}

export function stripInlineFormatting(input: string): string {
	return parseFormattedRuns(input)
		.map((r) => r.text)
		.join('');
}

export function inferContactKind(piece: string): ContactKind {
	const low = piece.trim().toLowerCase();
	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(low) || low.startsWith('mailto:')) return 'email';
	if (low.startsWith('tel:') || /^\+?[\d\s().-]{7,}$/.test(low)) return 'phone';
	if (low.includes('github.com')) return 'github';
	if (low.includes('linkedin.com')) return 'linkedin';
	if (low.includes('x.com/') || low.includes('twitter.com/')) return 'x';
	if (
		low.startsWith('http://') ||
		low.startsWith('https://') ||
		/^[\w.-]+\.[a-z]{2,}(\/|$)/.test(low)
	) {
		return 'website';
	}
	return 'location';
}

export function sanitizeContactHref(
	rawUrl: string,
	kind: ContactKind = 'custom',
	labelFallback = ''
): string | null {
	const candidate = (rawUrl.trim() || labelFallback.trim()).replace(/[\r\n\t]/g, '');
	if (!candidate) return null;
	if (/^(javascript|data|vbscript|file):/i.test(candidate)) return null;

	const low = candidate.toLowerCase();

	if (low.startsWith('mailto:') || low.startsWith('tel:')) {
		return candidate;
	}

	if (low.startsWith('https://') || low.startsWith('http://')) {
		try {
			return new URL(candidate).toString();
		} catch {
			return null;
		}
	}

	if (kind === 'email' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
		return `mailto:${candidate}`;
	}

	if (kind === 'phone' || /^\+?[\d\s().-]{7,}$/.test(candidate)) {
		const normalized = candidate.replace(/[^\d+]/g, '');
		return normalized.length >= 7 ? `tel:${normalized}` : null;
	}

	if (kind === 'github' && !candidate.includes('.')) {
		return `https://github.com/${candidate.replace(/^@/, '')}`;
	}

	if (kind === 'linkedin' && !candidate.includes('.')) {
		const handle = candidate.replace(/^\/?(?:in\/)?/, '');
		return `https://linkedin.com/in/${handle}`;
	}

	if (kind === 'x' && !candidate.includes('.')) {
		return `https://x.com/${candidate.replace(/^@/, '')}`;
	}

	if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(candidate)) {
		try {
			return new URL(`https://${candidate}`).toString();
		} catch {
			return null;
		}
	}

	return null;
}

export function resolveContactItemHref(item: ContactItem): string | null {
	if (!item.clickable) return null;
	return sanitizeContactHref(item.url, item.kind, item.label);
}

export function resolveEntryHref(rawUrl: string | undefined): string | null {
	const clean = rawUrl?.trim() ?? '';
	if (!clean) return null;
	return sanitizeContactHref(clean, 'website', '');
}

export function formatEntryLinkLabel(rawUrl: string | undefined): string {
	const href = resolveEntryHref(rawUrl);
	if (!href) return '';
	return href.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
}

export function parseLegacyContactString(raw: string): ContactItem[] {
	const cleaned = raw.trim();
	if (!cleaned) return [];

	return cleaned
		.split(/\s*(?:\||•|·)\s*/)
		.map((part) => part.trim())
		.filter(Boolean)
		.slice(0, 16)
		.map((piece) => {
			const kind = inferContactKind(piece);
			const clickable = kind !== 'location' && kind !== 'custom';
			const url = clickable ? (sanitizeContactHref('', kind, piece) ?? '') : '';
			return {
				id: `cnt-${crypto.randomUUID().slice(0, 6)}`,
				kind,
				label: piece,
				url,
				clickable
			};
		});
}

export function formatContactItemsSummary(items: ContactItem[]): string {
	return items
		.map((item) => item.label.trim())
		.filter(Boolean)
		.join(' | ');
}

export function getResolvedContactItems(content: ResumeContent): ContactItem[] {
	const items = content?.contactItems;
	if (Array.isArray(items) && items.length > 0) {
		return items.filter((item) => item.label.trim().length > 0);
	}
	return parseLegacyContactString(content?.contact ?? '');
}

export function isCustomSectionKey(key: string): key is `custom:${string}` {
	return key.startsWith('custom:');
}

export function customSectionIdFromKey(key: SectionKey): string | null {
	return isCustomSectionKey(key) ? key.slice('custom:'.length) : null;
}

export function findCustomSection(content: ResumeContent, key: SectionKey): CustomSection | null {
	const id = customSectionIdFromKey(key);
	if (!id) return null;
	const sections = Array.isArray(content?.customSections) ? content.customSections : [];
	return sections.find((c) => c.id === id) ?? null;
}

export function getSectionTitle(content: ResumeContent, key: SectionKey): string {
	const customOverride = content?.sectionTitles?.[key]?.trim();
	if (customOverride) return customOverride;

	const customSec = findCustomSection(content, key);
	if (customSec) return customSec.title.trim() || 'Additional Details';

	return DEFAULT_SECTION_TITLES[key as BuiltinSectionKey] ?? 'Section';
}

/**
 * Clean one filename component for downloads: strips path separators and
 * illegal filename characters, collapses whitespace, trims edge
 * dots/dashes. Unicode letters (CJK, Arabic, accented names) are kept —
 * server downloads encode them via RFC 5987 `filename*`.
 */
export function cleanFilenamePart(value: string | null | undefined): string {
	if (!value) return '';
	return value
		// eslint-disable-next-line no-control-regex -- stripping control chars is the point
		.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^[.\s-]+/, '')
		.replace(/[.\s-]+$/, '');
}

/**
 * Canonical resume PDF base name: "Person Name - Role" (headline),
 * falling back to the resume/document title, then "Resume".
 * Capped at 96 chars so downloads stay tidy on every OS/filesystem.
 */
export function buildResumePdfBaseName(input: {
	name?: string | null;
	role?: string | null;
	title?: string | null;
}): string {
	const person = cleanFilenamePart(input.name);
	const role = cleanFilenamePart(input.role);
	const fallback = cleanFilenamePart(input.title);
	let base = person ? (role ? `${person} - ${role}` : person) : fallback || 'Resume';
	if (base.length > 96) {
		base = base
			.slice(0, 96)
			.trim()
			.replace(/[.\s-]+$/, '');
	}
	return base || 'Resume';
}

export function buildResumePdfFilename(input: {
	name?: string | null;
	role?: string | null;
	title?: string | null;
}): string {
	return `${buildResumePdfBaseName(input)}.pdf`;
}

export function getEffectiveSectionOrder(
	content: ResumeContent,
	order: SectionKey[] | undefined
): SectionKey[] {
	const result: SectionKey[] = [];
	const customSections = Array.isArray(content?.customSections) ? content.customSections : [];
	const inputOrder = Array.isArray(order) && order.length > 0 ? order : BUILTIN_SECTIONS;
	const validCustomKeys = new Set(customSections.map((c) => `custom:${c.id}` as SectionKey));

	for (const key of inputOrder) {
		if (isCustomSectionKey(key)) {
			if (validCustomKeys.has(key) && !result.includes(key)) {
				result.push(key);
			}
		} else if (!result.includes(key)) {
			result.push(key);
		}
	}

	for (const c of customSections) {
		const k: SectionKey = `custom:${c.id}`;
		if (!result.includes(k)) result.push(k);
	}

	return result;
}
