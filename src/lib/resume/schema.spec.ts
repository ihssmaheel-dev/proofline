import { describe, expect, it } from 'vitest';
import {
	formatEntryLinkLabel,
	getEffectiveSectionOrder,
	getResolvedContactItems,
	parseFormattedRuns,
	parseLegacyContactString,
	resolveEntryHref,
	sanitizeContactHref,
	stripInlineFormatting
} from './format';
import { resumeToPlainText } from './plain-text';
import {
	CANONICAL_TEMPLATES,
	createDefaultContent,
	createDefaultStyle,
	normalizeResumeContent,
	normalizeResumeStyle,
	normalizeTemplate,
	ResumeSnapshotSchema,
	ResumeStyleSchema,
	type ResumeContent,
	type ResumeStyle
} from './schema';

describe('resume schema & formatting (schema.ts / format.ts)', () => {
	it('normalizes legacy and all 18 canonical template aliases', () => {
		expect(CANONICAL_TEMPLATES).toHaveLength(18);
		expect(normalizeTemplate('modern')).toBe('atelier');
		expect(normalizeTemplate('classic')).toBe('monograph');
		expect(normalizeTemplate('swiss')).toBe('swiss');
		expect(normalizeTemplate('compact')).toBe('compact');
		expect(normalizeTemplate('executive')).toBe('executive');
		expect(normalizeTemplate('split rail')).toBe('sidebar');
		expect(normalizeTemplate('meridian')).toBe('meridian');
		expect(normalizeTemplate('minimalist')).toBe('minimal');
		expect(normalizeTemplate('academic')).toBe('harvard');
		expect(normalizeTemplate('scandi')).toBe('nordic');
		expect(normalizeTemplate('broadsheet')).toBe('gazette');
		expect(normalizeTemplate('timeline')).toBe('chrono');
		expect(normalizeTemplate('finance')).toBe('ledger');
		expect(normalizeTemplate('product')).toBe('studio');
		expect(normalizeTemplate('portfolio')).toBe('folio');
		expect(normalizeTemplate('band')).toBe('horizon');
		expect(normalizeTemplate('oxford')).toBe('cambridge');
		expect(normalizeTemplate('lead')).toBe('verve');
		expect(normalizeTemplate('unknown')).toBe('atelier');
	});

	it('validates default resume snapshot, fonts, lineHeight, textAlign, and bullets toggle', () => {
		const snap = ResumeSnapshotSchema.parse({
			title: 'Master resume',
			company: '',
			tags: '',
			content: createDefaultContent(),
			style: createDefaultStyle()
		});
		expect(snap.style.tpl).toBe('atelier');
		expect(snap.style.lineHeight).toBe(1.52);
		expect(snap.style.headingFont).toBe('template');
		expect(snap.style.bodyFont).toBe('template');
		expect(snap.style.textAlign).toBe('left');
		expect(snap.style.bullets).toBe(true);
		expect(snap.style.order).toEqual(['summary', 'skills', 'experience', 'projects', 'education']);

		const customStyle = ResumeStyleSchema.parse({
			tpl: 'harvard',
			headingFont: 'libre-baskerville',
			bodyFont: 'ibm-plex-sans',
			textAlign: 'justify',
			bullets: false
		});
		expect(customStyle.headingFont).toBe('libre-baskerville');
		expect(customStyle.bodyFont).toBe('ibm-plex-sans');
		expect(customStyle.textAlign).toBe('justify');
		expect(customStyle.bullets).toBe(false);

		expect(() => ResumeStyleSchema.parse({ color: 'red' })).toThrow();
		expect(() => ResumeStyleSchema.parse({ size: 99 })).toThrow();
		expect(() => ResumeStyleSchema.parse({ lineHeight: 3 })).toThrow();
	});

	it('parses **bold** and *italic* runs cleanly without HTML and sanitizes contact URLs', () => {
		const runs = parseFormattedRuns('Cut latency by **42%** on *core* APIs.');
		expect(runs).toEqual([
			{ text: 'Cut latency by ', bold: false, italic: false },
			{ text: '42%', bold: true, italic: false },
			{ text: ' on ', bold: false, italic: false },
			{ text: 'core', bold: false, italic: true },
			{ text: ' APIs.', bold: false, italic: false }
		]);
		expect(stripInlineFormatting('Built **Cognitflow** cleanly.')).toBe(
			'Built Cognitflow cleanly.'
		);

		expect(sanitizeContactHref('javascript:alert(1)', 'website')).toBeNull();
		expect(sanitizeContactHref('', 'email', 'you@domain.com')).toBe('mailto:you@domain.com');
		expect(sanitizeContactHref('', 'phone', '+91 98765 43210')).toBe('tel:+919876543210');
		expect(sanitizeContactHref('github.com/ihssmaheel-dev', 'github')).toBe(
			'https://github.com/ihssmaheel-dev'
		);
		expect(resolveEntryHref('cognitflow.io')).toBe('https://cognitflow.io/');
		expect(resolveEntryHref('javascript:alert(1)')).toBeNull();
		expect(
			formatEntryLinkLabel('https://www.github.com/ihssmaheel-dev/modular-monolith-starter/')
		).toBe('github.com/ihssmaheel-dev/modular-monolith-starter');
		expect(formatEntryLinkLabel('https://cognitflow.io/')).toBe('cognitflow.io');

		const parsed = parseLegacyContactString('India | you@domain.com | +91 98765 43210');
		expect(parsed).toHaveLength(3);
		expect(parsed[0].kind).toBe('location');
		expect(parsed[0].clickable).toBe(false);
		expect(parsed[1].kind).toBe('email');
		expect(parsed[1].url).toBe('mailto:you@domain.com');
		expect(parsed[2].kind).toBe('phone');
		expect(parsed[2].url).toBe('tel:+919876543210');
	});

	it('normalizes legacy DB rows missing customSections, contactItems, fonts, and lineHeight without throwing', () => {
		const legacyRawContent = {
			name: 'Legacy User',
			role: 'Backend Engineer',
			contact: 'github.com/legacy-user | hello@legacy.dev',
			summary: 'Built APIs.',
			skills: 'Node.js, SQL',
			experience: [],
			projects: [],
			education: []
		};
		const legacyRawStyle = {
			tpl: 'modern',
			color: '#143B30',
			size: 14,
			density: 'balanced',
			order: ['summary', 'skills', 'experience', 'projects', 'education'],
			off: []
		};

		// Even un-normalized partial objects should never crash format helpers
		expect(
			getEffectiveSectionOrder(
				legacyRawContent as unknown as ResumeContent,
				(legacyRawStyle as unknown as ResumeStyle).order
			)
		).toEqual(['summary', 'skills', 'experience', 'projects', 'education']);
		expect(
			getResolvedContactItems(legacyRawContent as unknown as ResumeContent).map((i) => i.kind)
		).toEqual(['github', 'email']);

		const content = normalizeResumeContent(legacyRawContent);
		const style = normalizeResumeStyle(legacyRawStyle);
		expect(content.customSections).toEqual([]);
		expect(content.contactItems).toEqual([]);
		expect(content.sectionTitles).toEqual({});
		expect(style.tpl).toBe('atelier');
		expect(style.lineHeight).toBe(1.52);
		expect(style.headingFont).toBe('template');
		expect(style.bodyFont).toBe('template');
		expect(resumeToPlainText(content, style)).toContain('Legacy User');
	});
});
