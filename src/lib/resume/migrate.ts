import { formatContactItemsSummary, parseLegacyContactString, resolveEntryHref } from './format';
import {
	BUILTIN_SECTIONS,
	CONTACT_KINDS,
	createDefaultContent,
	createDefaultStyle,
	DENSITIES,
	FONT_KEYS,
	HEX_COLOR_RE,
	normalizeTemplate,
	ResumeSnapshotSchema,
	SECTION_KEY_RE,
	type ContactItem,
	type ContactKind,
	type CustomSection,
	type DensityKey,
	type FontKey,
	type ResumeEntry,
	type ResumeSnapshot,
	type SectionKey
} from './schema';

export function parseEntriesText(raw: string, existingIds: string[] = []): ResumeEntry[] {
	const trimmed = raw.trim();
	if (!trimmed) return [];

	return trimmed
		.split(/\n\s*\n/)
		.map((block, index) => {
			const lines = block
				.split('\n')
				.map((l) => l.trimEnd())
				.filter((l) => l.trim().length > 0);
			if (lines.length === 0) return null;

			const [headerLine, ...bulletLines] = lines;
			const parts = headerLine.split('|').map((p) => p.trim());
			const title = parts[0] ?? '';
			const subtitle = parts[1] ?? '';
			let dates = '';
			let url = '';
			if (parts.length >= 4) {
				const lastPart = parts[parts.length - 1];
				const looksLikeLink =
					/^(?:https?:\/\/|www\.|[a-z0-9-]+(?:\.[a-z0-9-]+)+\S*)/i.test(lastPart) &&
					Boolean(resolveEntryHref(lastPart));
				if (looksLikeLink) {
					url = lastPart;
					dates = parts.slice(2, -1).join(' | ');
				} else {
					dates = parts.slice(2).join(' | ');
				}
			} else if (parts.length === 3) {
				dates = parts[2] ?? '';
			}
			const bullets = bulletLines
				.map((b) => b.replace(/^\s*(?:[-•]\s*|\*\s+)/, '').trim())
				.filter(Boolean);

			return {
				id: existingIds[index] || crypto.randomUUID().slice(0, 8),
				title,
				subtitle,
				dates,
				url,
				bullets
			};
		})
		.filter((entry): entry is ResumeEntry => entry !== null);
}

export function entriesToText(entries: ResumeEntry[]): string {
	return entries
		.map((entry) => {
			const headerParts = [entry.title, entry.subtitle, entry.dates].map((p) => p.trim());
			const cleanUrl = (entry.url ?? '').trim();
			if (cleanUrl) {
				headerParts.push(cleanUrl);
			} else {
				while (headerParts.length > 1 && !headerParts[headerParts.length - 1]) {
					headerParts.pop();
				}
			}
			const header = headerParts.join(' | ');
			const bullets = entry.bullets
				.map((b) => b.trim())
				.filter(Boolean)
				.map((b) => `- ${b}`);
			return [header, ...bullets].filter(Boolean).join('\n');
		})
		.filter(Boolean)
		.join('\n\n');
}

function asString(v: unknown, fallback = ''): string {
	return typeof v === 'string' ? v : fallback;
}

function clampSize(raw: unknown, fallback = 14): number {
	const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? parseFloat(raw) : NaN;
	if (!Number.isFinite(n)) return fallback;
	return Math.min(18, Math.max(11, Math.round(n * 2) / 2));
}

function clampLineHeight(raw: unknown, fallback = 1.52): number {
	const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? parseFloat(raw) : NaN;
	if (!Number.isFinite(n)) return fallback;
	return Math.min(2.0, Math.max(1.15, Math.round(n * 20) / 20));
}

function sanitizeFontKey(raw: unknown, fallback: FontKey = 'template'): FontKey {
	if (typeof raw === 'string' && (FONT_KEYS as readonly string[]).includes(raw)) {
		return raw as FontKey;
	}
	return fallback;
}

function sanitizeOrder(raw: unknown, customIds: string[] = []): SectionKey[] {
	const customKeys = customIds.map((id) => `custom:${id}` as SectionKey);
	const allowedCustom = new Set<string>(customKeys);
	if (!Array.isArray(raw)) return [...BUILTIN_SECTIONS, ...customKeys];

	const valid = raw.filter((k): k is SectionKey => {
		if (typeof k !== 'string' || !SECTION_KEY_RE.test(k)) return false;
		if (k.startsWith('custom:')) return allowedCustom.has(k);
		return true;
	});
	const merged = [...new Set(valid)];
	for (const s of BUILTIN_SECTIONS) {
		if (!merged.includes(s)) merged.push(s);
	}
	for (const ck of customKeys) {
		if (!merged.includes(ck)) merged.push(ck);
	}
	return merged;
}

function sanitizeOff(raw: unknown): SectionKey[] {
	if (!Array.isArray(raw)) return [];
	return [
		...new Set(raw.filter((k): k is SectionKey => typeof k === 'string' && SECTION_KEY_RE.test(k)))
	];
}

function toEntries(val: unknown): ResumeEntry[] {
	if (Array.isArray(val)) {
		return val.map((item) => {
			const e = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
			return {
				id: asString(e.id) || crypto.randomUUID().slice(0, 8),
				title: asString(e.title),
				subtitle: asString(e.subtitle),
				dates: asString(e.dates),
				url: asString(e.url ?? e.link ?? e.href),
				bullets: Array.isArray(e.bullets)
					? e.bullets.filter((b): b is string => typeof b === 'string')
					: []
			};
		});
	}
	if (typeof val === 'string') return parseEntriesText(val);
	return [];
}

function toContactItems(rawItems: unknown, legacyContact: string): ContactItem[] {
	if (Array.isArray(rawItems) && rawItems.length > 0) {
		return rawItems.slice(0, 16).map((item) => {
			const c = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
			const rawKind = asString(c.kind, 'custom');
			const kind: ContactKind = (CONTACT_KINDS as readonly string[]).includes(rawKind)
				? (rawKind as ContactKind)
				: 'custom';
			return {
				id: asString(c.id) || `cnt-${crypto.randomUUID().slice(0, 6)}`,
				kind,
				label: asString(c.label),
				url: asString(c.url),
				clickable: typeof c.clickable === 'boolean' ? c.clickable : kind !== 'location'
			};
		});
	}
	return parseLegacyContactString(legacyContact);
}

function toCustomSections(raw: unknown): CustomSection[] {
	if (!Array.isArray(raw)) return [];
	return raw.slice(0, 15).map((item) => {
		const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
		const rawId = asString(s.id).replace(/[^a-zA-Z0-9_-]/g, '') || crypto.randomUUID().slice(0, 6);
		const rawLayout = asString(s.layout, 'entries');
		const layout =
			rawLayout === 'list' || rawLayout === 'text' || rawLayout === 'entries'
				? rawLayout
				: 'entries';
		return {
			id: rawId,
			title: asString(s.title, 'Additional Details').trim() || 'Additional Details',
			layout,
			text: asString(s.text),
			entries: toEntries(s.entries)
		};
	});
}

function toSectionTitles(raw: unknown): Record<string, string> {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
	const out: Record<string, string> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		if (typeof v === 'string' && v.trim() && SECTION_KEY_RE.test(k)) {
			out[k] = v.trim().slice(0, 120);
		}
	}
	return out;
}

export function migrateResumeObject(input: unknown): ResumeSnapshot {
	if (!input || typeof input !== 'object') {
		throw new Error('Resume file must contain a valid object.');
	}

	const raw = input as Record<string, unknown>;
	const meta =
		raw.meta && typeof raw.meta === 'object' ? (raw.meta as Record<string, unknown>) : {};
	const merged = { ...meta, ...raw };

	// Modern structured { content, style } shape
	if (merged.content && typeof merged.content === 'object') {
		const defContent = createDefaultContent();
		const defStyle = createDefaultStyle();
		const rawContent = merged.content as Record<string, unknown>;
		const rawStyle =
			merged.style && typeof merged.style === 'object'
				? (merged.style as Record<string, unknown>)
				: {};

		const legacyContact = asString(rawContent.contact);
		const contactItems = toContactItems(rawContent.contactItems, legacyContact);
		const customSections = toCustomSections(rawContent.customSections);
		const customIds = customSections.map((c) => c.id);

		const colorRaw = asString(rawStyle.color, defStyle.color);
		const densityRaw = asString(rawStyle.density, defStyle.density);

		return ResumeSnapshotSchema.parse({
			title: asString(merged.title, 'Imported resume').trim() || 'Imported resume',
			company: asString(merged.company),
			tags: asString(merged.tags),
			content: {
				name: asString(rawContent.name, defContent.name),
				role: asString(rawContent.role),
				contact: legacyContact || formatContactItemsSummary(contactItems),
				contactItems,
				summary: asString(rawContent.summary),
				skills: asString(rawContent.skills),
				experience: toEntries(rawContent.experience),
				projects: toEntries(rawContent.projects),
				education: toEntries(rawContent.education),
				customSections,
				sectionTitles: toSectionTitles(rawContent.sectionTitles)
			},
			style: {
				tpl: normalizeTemplate(asString(rawStyle.tpl, defStyle.tpl)),
				color: HEX_COLOR_RE.test(colorRaw) ? colorRaw : defStyle.color,
				size: clampSize(rawStyle.size, defStyle.size),
				lineHeight: clampLineHeight(rawStyle.lineHeight, defStyle.lineHeight),
				headingFont: sanitizeFontKey(rawStyle.headingFont, defStyle.headingFont),
				bodyFont: sanitizeFontKey(rawStyle.bodyFont, defStyle.bodyFont),
				density: (DENSITIES as readonly string[]).includes(densityRaw)
					? (densityRaw as DensityKey)
					: defStyle.density,
				order: sanitizeOrder(rawStyle.order, customIds),
				off: sanitizeOff(rawStyle.off)
			}
		});
	}

	// Legacy prototype format
	const colorRaw = asString(merged.color, '#143B30');
	const densityRaw = asString(merged.density, 'balanced');
	const legacyContact = asString(merged.contact);
	const contactItems = toContactItems(merged.contactItems, legacyContact);
	const customSections = toCustomSections(merged.customSections);
	const customIds = customSections.map((c) => c.id);

	return ResumeSnapshotSchema.parse({
		title: asString(merged.title, 'Imported resume').trim() || 'Imported resume',
		company: asString(merged.company),
		tags: asString(merged.tags),
		content: {
			name: asString(merged.name),
			role: asString(merged.role),
			contact: legacyContact || formatContactItemsSummary(contactItems),
			contactItems,
			summary: asString(merged.summary),
			skills: asString(merged.skills),
			experience: toEntries(merged.experience),
			projects: toEntries(merged.projects),
			education: toEntries(merged.education),
			customSections,
			sectionTitles: toSectionTitles(merged.sectionTitles)
		},
		style: {
			tpl: normalizeTemplate(asString(merged.tpl, 'modern')),
			color: HEX_COLOR_RE.test(colorRaw) ? colorRaw : '#143B30',
			size: clampSize(merged.size, 14),
			lineHeight: clampLineHeight(merged.lineHeight, 1.52),
			headingFont: sanitizeFontKey(merged.headingFont, 'template'),
			bodyFont: sanitizeFontKey(merged.bodyFont, 'template'),
			density: (DENSITIES as readonly string[]).includes(densityRaw)
				? (densityRaw as DensityKey)
				: 'balanced',
			order: sanitizeOrder(merged.order, customIds),
			off: sanitizeOff(merged.off)
		}
	});
}

export function importResumesFromJson(jsonText: string): ResumeSnapshot[] {
	const parsed: unknown = JSON.parse(jsonText);
	const items = Array.isArray(parsed) ? parsed : [parsed];
	if (items.length === 0) {
		throw new Error('File does not contain any resumes.');
	}
	if (items.length > 50) {
		throw new Error('Cannot import more than 50 resumes at once.');
	}
	return items.map((item) => migrateResumeObject(item));
}
