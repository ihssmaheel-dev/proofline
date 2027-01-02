import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
	CANONICAL_TEMPLATES,
	createDefaultContent,
	createDefaultStyle,
	type ResumeSnapshot
} from '#lib/resume/schema';
import { generateResumePdf, pdfContentDisposition } from '#lib/server/resume-pdf';

function decodeContentStream(obj: unknown): string {
	if (!(obj instanceof PDFRawStream)) return '';
	let raw: Uint8Array;
	try {
		raw = inflateSync(obj.contents);
	} catch {
		raw = obj.contents;
	}
	const str = Buffer.from(raw).toString('latin1');
	const out: string[] = [];
	const matches = str.matchAll(/(?:<([0-9a-fA-F]+)>|\(([^()]*)\))\s*Tj/g);
	for (const m of matches) {
		if (m[1]) {
			out.push(Buffer.from(m[1], 'hex').toString('latin1'));
		} else if (m[2]) {
			out.push(m[2].replace(/\\([()\\])/g, '$1'));
		}
	}
	return out.join('');
}

async function extractTextStream(pdfBytes: Uint8Array): Promise<string> {
	const doc = await PDFDocument.load(pdfBytes);
	const chunks: string[] = [];
	for (const [, obj] of doc.context.enumerateIndirectObjects()) {
		const decoded = decodeContentStream(obj);
		if (decoded) chunks.push(decoded);
	}
	return chunks.join('');
}

async function extractTextPerPage(pdfBytes: Uint8Array): Promise<string[]> {
	const doc = await PDFDocument.load(pdfBytes);
	return doc.getPages().map((page) => {
		const contents = page.node.Contents();
		if (!contents) return '';
		if (contents instanceof PDFArray) {
			const parts: string[] = [];
			for (let i = 0; i < contents.size(); i++) {
				parts.push(decodeContentStream(doc.context.lookup(contents.get(i))));
			}
			return parts.join('');
		}
		return decodeContentStream(doc.context.lookup(contents));
	});
}

describe('server PDF generator (resume-pdf.ts)', () => {
	it('renders valid ATS-extractable A4 PDFs for all 18 templates, justify alignment, and bullet toggle', async () => {
		for (const tpl of CANONICAL_TEMPLATES) {
			const snapshot: ResumeSnapshot = {
				title: `Resume ${tpl}`,
				company: 'Studio',
				tags: 'fullstack, distributed',
				content: {
					...createDefaultContent(),
					contactItems: [
						{
							id: 'c1',
							kind: 'email',
							label: 'you@domain.com',
							url: 'mailto:you@domain.com',
							clickable: true
						},
						{
							id: 'c2',
							kind: 'phone',
							label: '+91 98765 43210',
							url: 'tel:+919876543210',
							clickable: true
						},
						{
							id: 'c3',
							kind: 'location',
							label: 'Chennai, India',
							url: '',
							clickable: false
						}
					],
					customSections: [
						{
							id: 'awards',
							title: 'Honors & Certifications',
							layout: 'list',
							text: '**First Prize** in Systems Hackathon 2025\nPublished open-source workflow starter',
							entries: []
						}
					],
					sectionTitles: {
						summary: 'Profile'
					}
				},
				style: {
					...createDefaultStyle(),
					tpl,
					headingFont: 'source-serif-4',
					bodyFont: 'ibm-plex-sans',
					lineHeight: 1.55,
					textAlign: tpl === 'meridian' || tpl === 'harvard' ? 'justify' : 'left',
					bullets: tpl !== 'minimal',
					order: ['summary', 'skills', 'experience', 'projects', 'education', 'custom:awards']
				}
			};

			const bytes = await generateResumePdf(snapshot);
			expect(bytes.byteLength).toBeGreaterThan(1000);
			expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');

			const extracted = await extractTextStream(bytes);
			expect(extracted).toContain('Mohamed Ismail S');
			expect(extracted).toContain('Full Stack Developer at Digitalize Cognitives');
			expect(extracted).toContain('Cognitflow, a low-code');
			expect(extracted).toContain('First Prize in Systems Hackathon 2025');
		}
	});

	it('sidebar template keeps education bullets and overflow skills (no silent content loss)', async () => {
		const manySkills = Array.from(
			{ length: 60 },
			(_, i) => `SkillNumber${i} deeply practised`
		).join('\n');
		const snapshot: ResumeSnapshot = {
			title: 'Sidebar overflow check',
			company: '',
			tags: '',
			content: {
				...createDefaultContent(),
				skills: manySkills,
				education: [
					{
						id: 'edu1',
						title: 'B.Tech Computer Science',
						subtitle: 'State University',
						dates: '2016 - 2020',
						url: '',
						bullets: [
							'Graduated with first-class honours distinction',
							'Thesis on distributed ledgers'
						]
					}
				]
			},
			style: { ...createDefaultStyle(), tpl: 'sidebar' }
		};

		const bytes = await generateResumePdf(snapshot);
		expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
		const extracted = await extractTextStream(bytes);
		// Bullets used to be skipped entirely in the sidebar rail.
		expect(extracted).toContain('first-class honours');
		expect(extracted).toContain('distributed ledgers');
		// Late skills lines overflow the first-page rail — they must continue,
		// not vanish.
		expect(extracted).toContain('SkillNumber59');
	});

	it('caches rendered bytes by snapshot hash (identical snapshot → same bytes object)', async () => {
		const snapshot: ResumeSnapshot = {
			title: 'Cache check',
			company: '',
			tags: '',
			content: createDefaultContent(),
			style: createDefaultStyle()
		};
		const first = await generateResumePdf(snapshot);
		const second = await generateResumePdf(JSON.parse(JSON.stringify(snapshot)) as ResumeSnapshot);
		expect(second).toBe(first);

		const changed = JSON.parse(JSON.stringify(snapshot)) as ResumeSnapshot;
		changed.content.name = 'Someone Else';
		const third = await generateResumePdf(changed);
		expect(third).not.toBe(first);
	});

	it('embeds rich metadata (title/author/subject/keywords/dates/Lang) and safe download headers', async () => {
		const snapshot: ResumeSnapshot = {
			title: 'Master resume',
			company: '',
			tags: 'TypeScript, Distributed Systems',
			content: {
				...createDefaultContent(),
				name: '田中 太郎',
				role: 'Principal Engineer'
			},
			style: createDefaultStyle()
		};

		const bytes = await generateResumePdf(snapshot);
		const loaded = await PDFDocument.load(bytes);
		expect(loaded.getTitle()).toBe('田中 太郎 — Principal Engineer');
		expect(loaded.getAuthor()).toBe('田中 太郎');
		expect(loaded.getSubject()).toBe('Principal Engineer');
		expect(loaded.getKeywords()).toContain('TypeScript');
		expect(loaded.getKeywords()).toContain('Principal Engineer');
		expect(loaded.getCreator()).toBe('Proofline');
		// pdf-lib's writer hardcodes Producer at save time (updateInfoDict);
		// Creator is the field we control for branding.
		expect(loaded.getProducer()).toContain('pdf-lib');
		expect(loaded.getCreationDate()).toBeInstanceOf(Date);
		expect(loaded.getModificationDate()).toBeInstanceOf(Date);
		const lang = loaded.catalog.get(PDFName.of('Lang'));
		expect(lang?.toString()).toContain('en-US');

		// RFC 5987 header: ASCII fallback + UTF-8 encoded unicode filename.
		const header = pdfContentDisposition('田中 太郎 - Principal Engineer.pdf');
		expect(header.startsWith('attachment; filename="')).toBe(true);
		expect(header).toContain("filename*=UTF-8''");
		expect(header).toContain('%E7%94%B0'); // 田, percent-encoded
		const asciiMatch = header.match(/filename="([^"]*)"/);
		expect(asciiMatch?.[1]).not.toContain('田');
		expect(asciiMatch?.[1]).not.toContain('"');
	});

	it('wraps overlong tokens instead of drawing past the margin', async () => {
		const longUrl = 'https://example.com/' + 'a'.repeat(220);
		const snapshot: ResumeSnapshot = {
			title: 'Long token check',
			company: '',
			tags: '',
			content: {
				...createDefaultContent(),
				summary: `Portfolio ${longUrl} end`,
				contactItems: [{ id: 'w1', kind: 'website', label: longUrl, url: longUrl, clickable: true }]
			},
			style: { ...createDefaultStyle(), tpl: 'atelier' }
		};

		const bytes = await generateResumePdf(snapshot);
		const extracted = await extractTextStream(bytes);
		// Token survives in chunks (text layer joins without spaces).
		expect(extracted.replace(/\s+/g, '')).toContain(longUrl.replace(/\s+/g, ''));
	});

	it('keeps sections and individual entries intact across page breaks (no half-cut sections)', async () => {
		const experience = Array.from({ length: 9 }, (_, i) => ({
			id: `exp-${i}`,
			title: `Senior Engineer Role ${i + 1}`,
			subtitle: `Company ${i + 1}`,
			dates: `202${i % 10} - Present`,
			url: '',
			bullets: [
				`Role ${i + 1} Bullet Alpha delivering scalable distributed backend services across multi-region clusters.`,
				`Role ${i + 1} Bullet Beta reducing p99 tail latency significantly across production API gateways.`,
				`Role ${i + 1} Bullet Gamma designing resilient event-driven workflows with high availability guarantees.`,
				`Role ${i + 1} Bullet Delta mentoring cross-functional engineering teams and leading design reviews.`
			]
		}));

		for (const tpl of ['atelier', 'swiss'] as const) {
			const snapshot: ResumeSnapshot = {
				title: `Pagination ${tpl}`,
				company: '',
				tags: '',
				content: {
					...createDefaultContent(),
					experience,
					customSections: [
						{
							id: 'certs',
							title: 'Certifications',
							layout: 'list',
							text: 'Cert Item One Verified\nCert Item Two Verified\nCert Item Three Verified\nCert Item Four Verified',
							entries: []
						}
					]
				},
				style: {
					...createDefaultStyle(),
					tpl,
					size: 15,
					lineHeight: 1.6,
					order: ['summary', 'skills', 'experience', 'custom:certs', 'education']
				}
			};

			const bytes = await generateResumePdf(snapshot);
			const pages = await extractTextPerPage(bytes);
			expect(pages.length).toBeGreaterThanOrEqual(2);
			for (const p of pages) {
				expect(p.trim().length).toBeGreaterThan(0);
			}

			// Every experience role's heading and all 4 bullets must reside on the exact same page.
			for (let i = 0; i < experience.length; i++) {
				const rolePageIdx = pages.findIndex((p) => p.includes(`Senior Engineer Role ${i + 1}`));
				expect(rolePageIdx).toBeGreaterThanOrEqual(0);
				expect(pages[rolePageIdx]).toContain(`Role ${i + 1} Bullet Alpha`);
				expect(pages[rolePageIdx]).toContain(`Role ${i + 1} Bullet Beta`);
				expect(pages[rolePageIdx]).toContain(`Role ${i + 1} Bullet Gamma`);
				expect(pages[rolePageIdx]).toContain(`Role ${i + 1} Bullet Delta`);
			}

			// Certifications fits on 1 page -> its heading + all items stay together on one page.
			const certHeadingPageIdx = pages.findIndex((p) => p.includes('CERTIFICATIONS'));
			expect(certHeadingPageIdx).toBeGreaterThanOrEqual(0);
			expect(pages[certHeadingPageIdx]).toContain('Cert Item One Verified');
			expect(pages[certHeadingPageIdx]).toContain('Cert Item Four Verified');
		}
	});

	it('fills page 1 cleanly under Skills when a single Experience role is tall (no giant gap)', async () => {
		const longBullets = Array.from(
			{ length: 20 },
			(_, i) =>
				`Achievement ${i + 1}: Architected and scaled resilient distributed TypeScript workflow pipelines handling high-throughput production workloads reliably across zone-${i + 1}.`
		);
		const snapshot: ResumeSnapshot = {
			title: 'Tall single role check',
			company: '',
			tags: '',
			content: {
				...createDefaultContent(),
				experience: [
					{
						id: 'main-role',
						title: 'Full Stack Developer',
						subtitle: 'Digitalize Cognitives',
						dates: '2024 - Present',
						url: '',
						bullets: longBullets
					}
				],
				projects: [
					{
						id: 'proj-1',
						title: 'modular-monolith-starter',
						subtitle: 'Next.js, NestJS',
						dates: '2025',
						url: '',
						bullets: ['Unified starter architecture for modular APIs and SSR frontends.']
					}
				]
			},
			style: {
				...createDefaultStyle(),
				tpl: 'atelier',
				size: 15,
				lineHeight: 1.6,
				order: ['summary', 'skills', 'experience', 'projects', 'education']
			}
		};

		const bytes = await generateResumePdf(snapshot);
		const pages = await extractTextPerPage(bytes);
		expect(pages.length).toBeGreaterThanOrEqual(2);
		// Page 1 must start Experience + initial bullets immediately under Skills (no giant blank bottom half).
		expect(pages[0]).toContain('SKILLS');
		expect(pages[0]).toContain('EXPERIENCE');
		expect(pages[0]).toContain('Digitalize Cognitives');
		expect(pages[0]).toContain('Achievement 1:');
		// Each individual bullet must stay intact on a single page (never split mid-bullet).
		for (let i = 1; i <= 20; i++) {
			const pageIdx = pages.findIndex((p) => p.includes(`Achievement ${i}:`));
			expect(pageIdx).toBeGreaterThanOrEqual(0);
			expect(pages[pageIdx]).toContain(`across zone-${i}.`);
		}
	});

	it('renders clickable URI link annotations for valid experience/project links and blocks unsafe protocols', async () => {
		const def = createDefaultContent();
		const snapshot: ResumeSnapshot = {
			title: 'Entry Links Check',
			company: '',
			tags: '',
			content: {
				...def,
				experience: [
					{
						...def.experience[0],
						url: 'cognitflow.io'
					},
					{
						id: 'exp-xss',
						title: 'Unsafe Entry',
						subtitle: 'Blocked Corp',
						dates: '2023',
						url: 'javascript:alert(1)',
						bullets: ['Safe text only']
					}
				],
				projects: [
					{
						...def.projects[0],
						url: 'https://github.com/ihssmaheel-dev/modular-monolith-starter'
					},
					{
						id: 'proj-long',
						title: 'Distributed Workflow Architecture Monograph',
						subtitle: 'Systems Research',
						dates: '2026',
						url: 'https://github.com/ihssmaheel-dev/architecture-case-studies/tree/main/distributed-queue-engine/benchmarks',
						bullets: ['Measured p99 queue dispatch throughput across shards']
					}
				]
			},
			style: {
				...createDefaultStyle(),
				tpl: 'folio',
				headingFont: 'eb-garamond',
				bodyFont: 'source-sans-3'
			}
		};

		const bytes = await generateResumePdf(snapshot);
		const doc = await PDFDocument.load(bytes);
		const annots = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray);
		expect(annots).toBeDefined();
		const uris: string[] = [];
		for (let i = 0; i < annots!.size(); i++) {
			const annot = doc.context.lookup(annots!.get(i));
			if (!(annot instanceof PDFDict)) continue;
			const action = annot.lookupMaybe(PDFName.of('A'), PDFDict);
			const uriObj = action?.lookupMaybe(PDFName.of('URI'), PDFString);
			if (uriObj) uris.push(uriObj.decodeText());
		}
		expect(uris).toContain('https://cognitflow.io/');
		expect(uris).toContain('https://github.com/ihssmaheel-dev/modular-monolith-starter');
		expect(uris).toContain(
			'https://github.com/ihssmaheel-dev/architecture-case-studies/tree/main/distributed-queue-engine/benchmarks'
		);
		expect(uris.some((u) => u.includes('javascript:'))).toBe(false);

		const text = await extractTextStream(bytes);
		expect(text).toContain('cognitflow.io');
		expect(text).toContain('github.com/ihssmaheel-dev/modular-monolith-starter');
		expect(text).toContain('benchmarks');
		expect(text).not.toContain('modular-monolith-st...');
	});
});
