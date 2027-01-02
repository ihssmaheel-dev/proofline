import { z } from 'zod';

export const BUILTIN_SECTIONS = [
	'summary',
	'skills',
	'experience',
	'projects',
	'education'
] as const;
export type BuiltinSectionKey = (typeof BUILTIN_SECTIONS)[number];

export const SECTION_KEY_RE =
	/^(summary|skills|experience|projects|education|custom:[a-zA-Z0-9_-]{1,40})$/;

export type SectionKey = BuiltinSectionKey | `custom:${string}`;
export const SectionKeySchema = z
	.string()
	.regex(SECTION_KEY_RE)
	.transform((v) => v as SectionKey);

export const CANONICAL_TEMPLATES = [
	'atelier',
	'monograph',
	'swiss',
	'compact',
	'executive',
	'sidebar',
	'meridian',
	'minimal',
	'harvard',
	'nordic',
	'gazette',
	'chrono',
	'ledger',
	'studio',
	'folio',
	'horizon',
	'cambridge',
	'verve'
] as const;
export type TemplateKey = (typeof CANONICAL_TEMPLATES)[number];

export const DENSITIES = ['compact', 'balanced', 'airy'] as const;
export type DensityKey = (typeof DENSITIES)[number];
export const DensitySchema = z.enum(DENSITIES);

export const TEXT_ALIGNS = ['left', 'justify'] as const;
export type TextAlignKey = (typeof TEXT_ALIGNS)[number];
export const TextAlignSchema = z.enum(TEXT_ALIGNS);

export const FONT_KEYS = [
	'template',
	'instrument-serif',
	'playfair-display',
	'eb-garamond',
	'crimson-pro',
	'newsreader',
	'source-serif-4',
	'merriweather',
	'libre-baskerville',
	'lora',
	'plus-jakarta',
	'inter',
	'source-sans-3',
	'manrope',
	'public-sans',
	'ibm-plex-sans',
	'dm-sans',
	'space-grotesk',
	'jetbrains-mono'
] as const;
export type FontKey = (typeof FONT_KEYS)[number];
export const FontKeySchema = z.enum(FONT_KEYS);

export const FONT_META: Array<{
	id: FontKey;
	label: string;
	note: string;
	cssValue: string;
	pdfFamily: 'serif' | 'sans' | 'mono' | 'template';
}> = [
	{
		id: 'template',
		label: 'Match Template',
		note: 'Uses the curated font for each layout',
		cssValue: '',
		pdfFamily: 'template'
	},
	{
		id: 'instrument-serif',
		label: 'Instrument Serif',
		note: 'High-contrast editorial display serif',
		cssValue: 'var(--font-display)',
		pdfFamily: 'serif'
	},
	{
		id: 'playfair-display',
		label: 'Playfair Display',
		note: 'Refined high-fashion editorial display serif',
		cssValue: 'var(--font-playfair)',
		pdfFamily: 'serif'
	},
	{
		id: 'eb-garamond',
		label: 'EB Garamond',
		note: 'Timeless scholarly & law editorial serif',
		cssValue: 'var(--font-eb-garamond)',
		pdfFamily: 'serif'
	},
	{
		id: 'crimson-pro',
		label: 'Crimson Pro',
		note: 'Crisp book-grade academic & consulting serif',
		cssValue: 'var(--font-crimson)',
		pdfFamily: 'serif'
	},
	{
		id: 'newsreader',
		label: 'Newsreader',
		note: 'Classic literary book serif',
		cssValue: 'var(--font-serif)',
		pdfFamily: 'serif'
	},
	{
		id: 'source-serif-4',
		label: 'Source Serif 4',
		note: 'Authoritative executive editorial serif',
		cssValue: 'var(--font-source-serif)',
		pdfFamily: 'serif'
	},
	{
		id: 'merriweather',
		label: 'Merriweather',
		note: 'Warm traditional reading serif',
		cssValue: 'var(--font-merriweather)',
		pdfFamily: 'serif'
	},
	{
		id: 'libre-baskerville',
		label: 'Libre Baskerville',
		note: 'Traditional academic & finance serif',
		cssValue: 'var(--font-baskerville)',
		pdfFamily: 'serif'
	},
	{
		id: 'lora',
		label: 'Lora',
		note: 'Balanced modern brushed serif',
		cssValue: 'var(--font-lora)',
		pdfFamily: 'serif'
	},
	{
		id: 'plus-jakarta',
		label: 'Plus Jakarta Sans',
		note: 'Warm contemporary reading sans',
		cssValue: 'var(--font-sans)',
		pdfFamily: 'sans'
	},
	{
		id: 'inter',
		label: 'Inter',
		note: 'Crisp modern neutral sans-serif',
		cssValue: 'var(--font-inter)',
		pdfFamily: 'sans'
	},
	{
		id: 'source-sans-3',
		label: 'Source Sans 3',
		note: 'Adobe classic humanist & ATS sans-serif',
		cssValue: 'var(--font-source-sans)',
		pdfFamily: 'sans'
	},
	{
		id: 'manrope',
		label: 'Manrope',
		note: 'Crisp modern geometric-humanist sans',
		cssValue: 'var(--font-manrope)',
		pdfFamily: 'sans'
	},
	{
		id: 'public-sans',
		label: 'Public Sans',
		note: 'Authoritative civic neutral sans-serif',
		cssValue: 'var(--font-public)',
		pdfFamily: 'sans'
	},
	{
		id: 'ibm-plex-sans',
		label: 'IBM Plex Sans',
		note: 'Structured corporate & engineering sans',
		cssValue: 'var(--font-ibm)',
		pdfFamily: 'sans'
	},
	{
		id: 'dm-sans',
		label: 'DM Sans',
		note: 'Clean friendly geometric sans',
		cssValue: 'var(--font-dm)',
		pdfFamily: 'sans'
	},
	{
		id: 'space-grotesk',
		label: 'Space Grotesk',
		note: 'Sharp architectural display sans',
		cssValue: 'var(--font-swiss)',
		pdfFamily: 'sans'
	},
	{
		id: 'jetbrains-mono',
		label: 'JetBrains Mono',
		note: 'Precision fixed-width accents',
		cssValue: 'var(--font-mono)',
		pdfFamily: 'mono'
	}
];

export const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export const TEMPLATE_ALIASES: Record<string, TemplateKey> = {
	atelier: 'atelier',
	modern: 'atelier',
	monograph: 'monograph',
	classic: 'monograph',
	swiss: 'swiss',
	'swiss grid': 'swiss',
	compact: 'compact',
	'tech ats': 'compact',
	ats: 'compact',
	executive: 'executive',
	exec: 'executive',
	sidebar: 'sidebar',
	'split rail': 'sidebar',
	split: 'sidebar',
	meridian: 'meridian',
	minimal: 'minimal',
	minimalist: 'minimal',
	clean: 'minimal',
	harvard: 'harvard',
	academic: 'harvard',
	nordic: 'nordic',
	scandi: 'nordic',
	gazette: 'gazette',
	broadsheet: 'gazette',
	chrono: 'chrono',
	timeline: 'chrono',
	ledger: 'ledger',
	finance: 'ledger',
	banking: 'ledger',
	studio: 'studio',
	product: 'studio',
	folio: 'folio',
	portfolio: 'folio',
	horizon: 'horizon',
	band: 'horizon',
	cambridge: 'cambridge',
	oxford: 'cambridge',
	fellowship: 'cambridge',
	verve: 'verve',
	lead: 'verve'
};

export function normalizeTemplate(input: string | undefined | null): TemplateKey {
	if (!input) return 'atelier';
	const key = input.trim().toLowerCase();
	return TEMPLATE_ALIASES[key] ?? 'atelier';
}

export const TemplateSchema = z
	.string()
	.transform((val) => normalizeTemplate(val))
	.pipe(z.enum(CANONICAL_TEMPLATES));

export const CONTACT_KINDS = [
	'email',
	'phone',
	'location',
	'website',
	'github',
	'linkedin',
	'x',
	'custom'
] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

export const ContactItemSchema = z.object({
	id: z.string().min(1).max(64),
	kind: z.enum(CONTACT_KINDS).default('custom'),
	label: z.string().max(160).default(''),
	url: z.string().max(400).default(''),
	clickable: z.boolean().default(true)
});
export type ContactItem = z.infer<typeof ContactItemSchema>;

export const ResumeEntrySchema = z.object({
	id: z.string().min(1).max(64),
	title: z.string().max(240).default(''),
	subtitle: z.string().max(240).default(''),
	dates: z.string().max(120).default(''),
	url: z.string().max(400).default(''),
	bullets: z.array(z.string().max(1200)).max(30).default([])
});
export type ResumeEntry = z.infer<typeof ResumeEntrySchema>;

export const CustomSectionSchema = z.object({
	id: z
		.string()
		.min(1)
		.max(40)
		.regex(/^[a-zA-Z0-9_-]+$/),
	title: z.string().min(1).max(120).default('Additional Details'),
	layout: z.enum(['entries', 'list', 'text']).default('entries'),
	text: z.string().max(4000).default(''),
	entries: z.array(ResumeEntrySchema).max(30).default([])
});
export type CustomSection = z.infer<typeof CustomSectionSchema>;

export const DEFAULT_SECTION_TITLES: Record<BuiltinSectionKey, string> = {
	summary: 'Summary',
	skills: 'Skills',
	experience: 'Experience',
	projects: 'Projects',
	education: 'Education'
};

export const ResumeContentSchema = z.object({
	name: z.string().max(160).default(''),
	role: z.string().max(200).default(''),
	contact: z.string().max(480).default(''),
	contactItems: z.array(ContactItemSchema).max(16).default([]),
	summary: z.string().max(4000).default(''),
	skills: z.string().max(4000).default(''),
	experience: z.array(ResumeEntrySchema).max(40).default([]),
	projects: z.array(ResumeEntrySchema).max(40).default([]),
	education: z.array(ResumeEntrySchema).max(20).default([]),
	customSections: z.array(CustomSectionSchema).max(15).default([]),
	sectionTitles: z.record(z.string().max(48), z.string().max(120)).default({})
});
export type ResumeContent = z.infer<typeof ResumeContentSchema>;

export const ResumeStyleSchema = z.object({
	tpl: TemplateSchema.default('atelier'),
	color: z
		.string()
		.regex(HEX_COLOR_RE, 'Color must be a 6-digit hex like #143B30')
		.default('#143B30'),
	size: z.number().min(11).max(18).default(14),
	lineHeight: z.number().min(1.15).max(2.0).default(1.52),
	headingFont: FontKeySchema.default('template'),
	bodyFont: FontKeySchema.default('template'),
	density: DensitySchema.default('balanced'),
	textAlign: TextAlignSchema.default('left'),
	bullets: z.boolean().default(true),
	order: z
		.array(SectionKeySchema)
		.transform((arr) => {
			const unique = [...new Set(arr)];
			for (const s of BUILTIN_SECTIONS) {
				if (!unique.includes(s)) unique.push(s);
			}
			return unique;
		})
		.default([...BUILTIN_SECTIONS]),
	off: z
		.array(SectionKeySchema)
		.transform((arr) => [...new Set(arr)])
		.default([])
});
export type ResumeStyle = z.infer<typeof ResumeStyleSchema>;

export const ResumeSnapshotSchema = z.object({
	title: z.string().min(1).max(180).default('Untitled resume'),
	company: z.string().max(120).default(''),
	tags: z.string().max(240).default(''),
	content: ResumeContentSchema,
	style: ResumeStyleSchema
});
export type ResumeSnapshot = z.infer<typeof ResumeSnapshotSchema>;

export const SWATCHES = [
	'#143B30',
	'#171A1C',
	'#1E3A5F',
	'#1E40AF',
	'#3B3154',
	'#5B2333',
	'#991B1B',
	'#B8432E',
	'#9A3412',
	'#0F766E',
	'#334155',
	'#44403C'
] as const;

export const TEMPLATE_META: Array<{
	id: TemplateKey;
	name: string;
	subtitle: string;
	description: string;
}> = [
	{
		id: 'atelier',
		name: 'Atelier',
		subtitle: 'Editorial Serif',
		description: 'Refined serif header, clean body lines, and forest accent rule'
	},
	{
		id: 'harvard',
		name: 'Harvard',
		subtitle: 'Classic Formal',
		description: 'Traditional centered header, full-width rules, and crisp right dates'
	},
	{
		id: 'swiss',
		name: 'Swiss Grid',
		subtitle: 'Two-Column Labels',
		description: 'Sharp left-column section labels paired with structured content'
	},
	{
		id: 'executive',
		name: 'Executive',
		subtitle: 'Leadership Split',
		description: 'Dual-column header with right-aligned contact block and bold dividers'
	},
	{
		id: 'monograph',
		name: 'Monograph',
		subtitle: 'Literary Book',
		description: 'Centered literary serif typography with timeless horizontal rules'
	},
	{
		id: 'nordic',
		name: 'Nordic',
		subtitle: 'Scandi Minimal',
		description: 'Wide-tracked architectural headings and calm structural symmetry'
	},
	{
		id: 'gazette',
		name: 'Gazette',
		subtitle: 'Broadsheet Style',
		description: 'Double hairline header rule with crisp typographic hierarchy'
	},
	{
		id: 'chrono',
		name: 'Chrono',
		subtitle: 'Timeline Accent',
		description: 'Subtle structured timeline markers along roles and milestones'
	},
	{
		id: 'compact',
		name: 'Compact',
		subtitle: 'High Density',
		description: 'Tinted section bands tuned for rich experience on a single page'
	},
	{
		id: 'sidebar',
		name: 'Split Rail',
		subtitle: 'Sidebar Layout',
		description: 'Dedicated left rail for contact, skills, and education beside experience'
	},
	{
		id: 'meridian',
		name: 'Meridian',
		subtitle: 'Centered Crisp',
		description: 'Clean centered masthead with balanced hairline dividers and open proportions'
	},
	{
		id: 'minimal',
		name: 'Minimal',
		subtitle: 'Airy Monograph',
		description: 'Generous open whitespace with fine left-edge section markers'
	},
	{
		id: 'ledger',
		name: 'Ledger',
		subtitle: 'Finance & Law',
		description: 'Double hairline formal masthead with classic small-caps section bars'
	},
	{
		id: 'studio',
		name: 'Studio',
		subtitle: 'Product & Design',
		description: 'Bold vertical accent masthead paired with structured left-bordered blocks'
	},
	{
		id: 'folio',
		name: 'Folio',
		subtitle: 'Curated Index',
		description: 'Architectural index column paired with editorial serif masthead typography'
	},
	{
		id: 'horizon',
		name: 'Horizon',
		subtitle: 'Tinted Header',
		description: 'Soft stationery header band with right-aligned details and crisp dividers'
	},
	{
		id: 'cambridge',
		name: 'Cambridge',
		subtitle: 'Academic CV',
		description: 'Scholarly serif hierarchy with framed double rule and square bullet markers'
	},
	{
		id: 'verve',
		name: 'Verve',
		subtitle: 'Tech Lead',
		description: 'Centered bold sans header with clean framed section tabs and crisp rhythm'
	}
];

export function createDefaultContent(): ResumeContent {
	return {
		name: 'Mohamed Ismail S',
		role: 'Full Stack Developer',
		contact: 'Villupuram, Tamil Nadu, India | github.com/ihssmaheel-dev',
		contactItems: [
			{
				id: 'cnt-loc',
				kind: 'location',
				label: 'Villupuram, Tamil Nadu, India',
				url: '',
				clickable: false
			},
			{
				id: 'cnt-gh',
				kind: 'github',
				label: 'github.com/ihssmaheel-dev',
				url: 'https://github.com/ihssmaheel-dev',
				clickable: true
			}
		],
		summary:
			'Full Stack Developer at **Digitalize Cognitives**, building **Cognitflow**, a low-code business application platform designed for reliability and speed.',
		skills:
			'Frontend: React 19, Svelte 5, TypeScript\nBackend: NestJS, Node.js, BullMQ\nData: MongoDB, Redis, SQLite',
		experience: [
			{
				id: 'exp-1',
				title: 'Full Stack Developer',
				subtitle: 'Digitalize Cognitives',
				dates: 'Present',
				url: '',
				bullets: [
					'Build and scale **Cognitflow** (NestJS, React 19, MongoDB, Redis, BullMQ) for enterprise workflow automation'
				]
			}
		],
		projects: [
			{
				id: 'proj-1',
				title: 'modular-monolith-starter',
				subtitle: 'NestJS, TanStack Start',
				dates: '',
				url: '',
				bullets: [
					'Clean starter template uniting a structured multi-module API and modern web workspace'
				]
			}
		],
		education: [],
		customSections: [],
		sectionTitles: {}
	};
}

export function createDefaultStyle(): ResumeStyle {
	return {
		tpl: 'atelier',
		color: '#143B30',
		size: 14,
		lineHeight: 1.52,
		headingFont: 'template',
		bodyFont: 'template',
		density: 'balanced',
		textAlign: 'left',
		bullets: true,
		order: [...BUILTIN_SECTIONS],
		off: []
	};
}

function createEmptyContent(): ResumeContent {
	return {
		name: '',
		role: '',
		contact: '',
		contactItems: [],
		summary: '',
		skills: '',
		experience: [],
		projects: [],
		education: [],
		customSections: [],
		sectionTitles: {}
	};
}

export function normalizeResumeContent(raw: unknown): ResumeContent {
	const parsed = ResumeContentSchema.safeParse(raw ?? {});
	if (parsed.success) return parsed.data;

	const obj =
		raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	const empty = createEmptyContent();
	const rescue = ResumeContentSchema.safeParse({
		name: typeof obj.name === 'string' ? obj.name : empty.name,
		role: typeof obj.role === 'string' ? obj.role : empty.role,
		contact: typeof obj.contact === 'string' ? obj.contact : empty.contact,
		contactItems: Array.isArray(obj.contactItems) ? obj.contactItems : empty.contactItems,
		summary: typeof obj.summary === 'string' ? obj.summary : empty.summary,
		skills: typeof obj.skills === 'string' ? obj.skills : empty.skills,
		experience: Array.isArray(obj.experience) ? obj.experience : empty.experience,
		projects: Array.isArray(obj.projects) ? obj.projects : empty.projects,
		education: Array.isArray(obj.education) ? obj.education : empty.education,
		customSections: Array.isArray(obj.customSections) ? obj.customSections : empty.customSections,
		sectionTitles:
			obj.sectionTitles &&
			typeof obj.sectionTitles === 'object' &&
			!Array.isArray(obj.sectionTitles)
				? obj.sectionTitles
				: empty.sectionTitles
	});
	return rescue.success ? rescue.data : empty;
}

export function normalizeResumeStyle(raw: unknown): ResumeStyle {
	const parsed = ResumeStyleSchema.safeParse(raw ?? {});
	if (parsed.success) return parsed.data;

	const obj =
		raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	const def = createDefaultStyle();
	const rescue = ResumeStyleSchema.safeParse({
		tpl: typeof obj.tpl === 'string' ? obj.tpl : def.tpl,
		color: typeof obj.color === 'string' && HEX_COLOR_RE.test(obj.color) ? obj.color : def.color,
		size:
			typeof obj.size === 'number' && Number.isFinite(obj.size)
				? Math.min(18, Math.max(11, obj.size))
				: def.size,
		lineHeight:
			typeof obj.lineHeight === 'number' && Number.isFinite(obj.lineHeight)
				? Math.min(2.0, Math.max(1.15, obj.lineHeight))
				: def.lineHeight,
		headingFont: typeof obj.headingFont === 'string' ? obj.headingFont : def.headingFont,
		bodyFont: typeof obj.bodyFont === 'string' ? obj.bodyFont : def.bodyFont,
		density: typeof obj.density === 'string' ? obj.density : def.density,
		textAlign: typeof obj.textAlign === 'string' ? obj.textAlign : def.textAlign,
		bullets: typeof obj.bullets === 'boolean' ? obj.bullets : def.bullets,
		order: Array.isArray(obj.order)
			? obj.order.filter((k): k is string => typeof k === 'string' && SECTION_KEY_RE.test(k))
			: def.order,
		off: Array.isArray(obj.off)
			? obj.off.filter((k): k is string => typeof k === 'string' && SECTION_KEY_RE.test(k))
			: def.off
	});
	return rescue.success ? rescue.data : def;
}

export function normalizeResumeSnapshot(raw: unknown): ResumeSnapshot {
	const obj =
		raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	return {
		title:
			typeof obj.title === 'string' && obj.title.trim()
				? obj.title.slice(0, 180)
				: 'Untitled resume',
		company: typeof obj.company === 'string' ? obj.company.slice(0, 120) : '',
		tags: typeof obj.tags === 'string' ? obj.tags.slice(0, 240) : '',
		content: normalizeResumeContent(obj.content),
		style: normalizeResumeStyle(obj.style)
	};
}
