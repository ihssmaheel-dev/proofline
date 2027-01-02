import {
	findCustomSection,
	formatContactItemsSummary,
	getEffectiveSectionOrder,
	getResolvedContactItems,
	getSectionTitle,
	resolveEntryHref,
	stripInlineFormatting
} from './format';
import type { ResumeContent, ResumeEntry, ResumeStyle, SectionKey } from './schema';

function formatEntriesPlainText(entries: ResumeEntry[]): string {
	return entries
		.map((entry) => {
			const headerLeft = [entry.title.trim(), entry.subtitle.trim()]
				.filter(Boolean)
				.map(stripInlineFormatting)
				.join(', ');
			const header = entry.dates.trim()
				? headerLeft
					? `${headerLeft} (${entry.dates.trim()})`
					: entry.dates.trim()
				: headerLeft;
			const href = resolveEntryHref(entry.url);
			const linkLine = href ? `Link: ${href}` : '';
			const bullets = entry.bullets
				.map((b) => stripInlineFormatting(b.trim()))
				.filter(Boolean)
				.map((b) => `  - ${b}`);
			return [header, linkLine, ...bullets].filter(Boolean).join('\n');
		})
		.filter(Boolean)
		.join('\n\n');
}

function sectionHasContent(content: ResumeContent, section: SectionKey): boolean {
	if (section === 'summary') return (content.summary ?? '').trim().length > 0;
	if (section === 'skills') return (content.skills ?? '').trim().length > 0;
	if (section === 'experience' || section === 'projects' || section === 'education') {
		return (content[section] ?? []).length > 0;
	}
	const custom = findCustomSection(content, section);
	if (!custom) return false;
	return custom.layout === 'entries'
		? (custom.entries ?? []).length > 0
		: (custom.text ?? '').trim().length > 0;
}

export function resumeToPlainText(content: ResumeContent, style: ResumeStyle): string {
	const lines: string[] = [];

	if (content.name?.trim()) lines.push(content.name.trim());
	if (content.role?.trim()) lines.push(content.role.trim());

	const contactLine =
		formatContactItemsSummary(getResolvedContactItems(content)) || (content.contact ?? '').trim();
	if (contactLine) lines.push(contactLine);

	const hidden = style?.off ?? [];
	for (const section of getEffectiveSectionOrder(content, style?.order)) {
		if (hidden.includes(section)) continue;
		if (!sectionHasContent(content, section)) continue;

		const title = getSectionTitle(content, section).toUpperCase();
		lines.push('');
		lines.push(title);
		lines.push('-'.repeat(title.length));

		if (section === 'summary' || section === 'skills') {
			lines.push(stripInlineFormatting((content[section] ?? '').trim()));
		} else if (section === 'experience' || section === 'projects' || section === 'education') {
			const formatted = formatEntriesPlainText(content[section] ?? []);
			if (formatted) lines.push(formatted);
		} else {
			const custom = findCustomSection(content, section);
			if (custom) {
				if (custom.layout === 'entries') {
					const formatted = formatEntriesPlainText(custom.entries ?? []);
					if (formatted) lines.push(formatted);
				} else if (custom.layout === 'list') {
					const listLines = (custom.text ?? '')
						.split('\n')
						.map((l) => stripInlineFormatting(l.trim().replace(/^(?:[-•]\s*|\*\s+)/, '')))
						.filter(Boolean)
						.map((l) => `- ${l}`);
					lines.push(listLines.join('\n'));
				} else {
					lines.push(stripInlineFormatting((custom.text ?? '').trim()));
				}
			}
		}
	}

	return lines.join('\n').trim();
}
