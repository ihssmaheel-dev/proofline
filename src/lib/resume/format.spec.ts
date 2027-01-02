import { describe, expect, it } from 'vitest';
import { buildResumePdfBaseName, buildResumePdfFilename, cleanFilenamePart } from './format';

describe('resume PDF filename helpers (format.ts)', () => {
	it('builds "Person - Role.pdf" and falls back cleanly', () => {
		expect(
			buildResumePdfFilename({
				name: 'Mohamed Ismail S',
				role: 'Full Stack Developer',
				title: 'Master resume'
			})
		).toBe('Mohamed Ismail S - Full Stack Developer.pdf');
		expect(buildResumePdfFilename({ name: 'Zara Khan', role: '', title: 'Master resume' })).toBe(
			'Zara Khan.pdf'
		);
		expect(buildResumePdfFilename({ name: '', role: '', title: 'Master resume' })).toBe(
			'Master resume.pdf'
		);
		expect(buildResumePdfFilename({ name: '  ', role: ' ', title: '' })).toBe('Resume.pdf');
		expect(buildResumePdfBaseName({ name: 'A B', role: 'C D', title: 'T' })).toBe('A B - C D');
	});

	it('strips path/illegal characters and collapses whitespace', () => {
		expect(cleanFilenamePart('  a/b\\c:d*e?f"g<h>i|j  ')).toBe('a b c d e f g h i j');
		expect(cleanFilenamePart('...--Leading and trailing--...')).toBe('Leading and trailing');
		expect(cleanFilenamePart('Line\nBreak\tTab')).toBe('Line Break Tab');
		expect(cleanFilenamePart('')).toBe('');
		expect(cleanFilenamePart(undefined)).toBe('');
	});

	it('keeps unicode names intact and caps length', () => {
		expect(buildResumePdfFilename({ name: '田中 太郎', role: 'エンジニア', title: '' })).toBe(
			'田中 太郎 - エンジニア.pdf'
		);
		const longName = 'A'.repeat(200);
		const filename = buildResumePdfFilename({ name: longName, role: 'Dev', title: '' });
		expect(filename.length).toBeLessThanOrEqual(100);
		expect(filename.endsWith('.pdf')).toBe(true);
		expect(filename.endsWith(' -.pdf')).toBe(false);
		expect(filename.endsWith(' .pdf')).toBe(false);
	});
});
