import { describe, expect, it } from 'vitest';
import {
	entriesToText,
	importResumesFromJson,
	migrateResumeObject,
	parseEntriesText
} from './migrate';
import { resumeToPlainText } from './plain-text';
import { computeSnapshotHash } from './hash';

describe('prototype JSON migration (migrate.ts)', () => {
	it('parses and round-trips structured entries from text blocks', () => {
		const text = `Full Stack Developer | Digitalize Cognitives | Present
- Built **Cognitflow** (NestJS, React 19, MongoDB)
* Scaled BullMQ workers

Senior Engineer | Acme Corp | 2021 - 2023
• Led platform migration`;

		const entries = parseEntriesText(text, ['e1', 'e2']);
		expect(entries).toHaveLength(2);
		expect(entries[0]).toEqual({
			id: 'e1',
			title: 'Full Stack Developer',
			subtitle: 'Digitalize Cognitives',
			dates: 'Present',
			url: '',
			bullets: ['Built **Cognitflow** (NestJS, React 19, MongoDB)', 'Scaled BullMQ workers']
		});
		expect(entries[1].title).toBe('Senior Engineer');
		expect(entries[1].bullets).toEqual(['Led platform migration']);

		const linkedText = `Cognitflow | Digitalize Cognitives | 2025 | cognitflow.io
- Shipped workflow engine`;
		const linkedEntries = parseEntriesText(linkedText, ['p1']);
		expect(linkedEntries[0].url).toBe('cognitflow.io');
		expect(entriesToText(linkedEntries)).toContain(
			'Cognitflow | Digitalize Cognitives | 2025 | cognitflow.io'
		);

		const back = entriesToText(entries);
		expect(back).toContain('Full Stack Developer | Digitalize Cognitives | Present');
		expect(back).toContain('- Built **Cognitflow** (NestJS, React 19, MongoDB)');
	});

	it('imports legacy resume JSON accurately with contact parsing and style defaults', () => {
		const legacyJson = JSON.stringify({
			id: 'old-123',
			title: 'Stripe Backend',
			company: 'Stripe',
			tags: 'backend, systems',
			name: 'Mohamed Ismail S',
			role: 'Full Stack Developer',
			contact: 'India | github.com/ihssmaheel-dev',
			summary: 'Building workflow systems.',
			skills: 'Backend: NestJS, Node.js\nData: Redis',
			experience:
				'Full Stack Developer | Digitalize Cognitives | Present\n- Work on Cognitflow (NestJS, React 19)',
			projects: 'modular-monolith-starter | NestJS, TanStack Start\n- Modular starter',
			education: 'B.E. CSE | Anna University | 2019 - 2023',
			order: ['experience', 'summary', 'skills', 'projects', 'education'],
			off: ['education'],
			tpl: 'classic',
			color: '#b8432e',
			size: '13.5',
			density: 'compact',
			updated: 1700000000000
		});

		const [migrated] = importResumesFromJson(legacyJson);
		expect(migrated.title).toBe('Stripe Backend');
		expect(migrated.company).toBe('Stripe');
		expect(migrated.style.tpl).toBe('monograph');
		expect(migrated.style.color).toBe('#b8432e');
		expect(migrated.style.size).toBe(13.5);
		expect(migrated.style.lineHeight).toBe(1.52);
		expect(migrated.style.density).toBe('compact');
		expect(migrated.style.off).toEqual(['education']);
		expect(migrated.style.order[0]).toBe('experience');
		expect(migrated.content.contactItems).toHaveLength(2);
		expect(migrated.content.contactItems[1].url).toBe('https://github.com/ihssmaheel-dev');
		expect(migrated.content.experience[0].subtitle).toBe('Digitalize Cognitives');
		expect(migrated.content.education[0].title).toBe('B.E. CSE');
	});

	it('supports custom sections, custom section titles, font customization, and clean plain text', () => {
		const snapshot = migrateResumeObject({
			meta: { title: 'Meta Wrapped', company: 'Linear', tags: 'ui' },
			content: {
				name: 'Ada Lovelace',
				role: 'Staff Engineer',
				contact: 'ada@example.com | github.com/ada',
				summary: 'Analytical **engines**.',
				skills: 'Math, Systems',
				experience: [],
				projects: [
					{
						id: 'pr1',
						title: 'Analytical Engine',
						subtitle: 'Lead Author',
						dates: '1843',
						url: 'github.com/ada/engine',
						bullets: ['First published algorithm']
					}
				],
				education: [],
				customSections: [
					{
						id: 'certs',
						title: 'Certifications',
						layout: 'list',
						text: '**AWS Solutions Architect** - 2025'
					}
				],
				sectionTitles: {
					summary: 'About Me'
				}
			},
			style: {
				tpl: 'executive',
				color: '#143B30',
				size: 15,
				lineHeight: 1.65,
				headingFont: 'newsreader',
				bodyFont: 'plus-jakarta',
				density: 'airy',
				order: ['custom:certs'],
				off: []
			}
		});
		expect(snapshot.title).toBe('Meta Wrapped');
		expect(snapshot.style.tpl).toBe('executive');
		expect(snapshot.style.lineHeight).toBe(1.65);
		expect(snapshot.style.headingFont).toBe('newsreader');
		expect(snapshot.style.order).toContain('custom:certs');

		const plain = resumeToPlainText(snapshot.content, snapshot.style);
		expect(plain).toContain('Ada Lovelace');
		expect(plain).toContain('Link: https://github.com/ada/engine');
		expect(plain).toContain('ABOUT ME');
		expect(plain).toContain('Analytical engines.');
		expect(plain).toContain('CERTIFICATIONS');
		expect(plain).toContain('- AWS Solutions Architect - 2025');
		expect(computeSnapshotHash(snapshot)).toHaveLength(16);
	});
});
