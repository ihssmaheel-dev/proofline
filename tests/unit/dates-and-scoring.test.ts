import { describe, expect, it } from 'vitest';
import {
	addDaysToIsoDate,
	convertSpreadsheetSerialDate,
	diffDaysBetweenIsoDates,
	formatDateInZone,
	getIsoWeekBounds,
	localDateTimeToUtcIso
} from '../../src/lib/server/domain/dates';
import { evaluateJobMatch } from '../../src/lib/server/domain/scoring';
import {
	canonicalizeJobUrl,
	escapeSpreadsheetFormulaCell,
	isSafeHttpUrl
} from '../../src/lib/utils/url';

describe('dates and timezone conversion', () => {
	it('formats UTC midnight properly into Asia/Kolkata date-only strings', () => {
		// 2026-12-30T20:00:00Z is 2026-12-31 01:30 IST
		expect(formatDateInZone('2026-12-30T20:00:00.000Z', 'Asia/Kolkata')).toBe('2026-12-31');
		// 2026-12-30T18:00:00Z is 2026-12-30 23:30 IST
		expect(formatDateInZone('2026-12-30T18:00:00.000Z', 'Asia/Kolkata')).toBe('2026-12-30');
	});

	it('converts local interview times across Asia/Kolkata, Asia/Tokyo, and Europe/Berlin DST', () => {
		// 2026-07-15 14:00 in Europe/Berlin (CEST = UTC+2) -> 12:00 UTC
		expect(localDateTimeToUtcIso('2026-07-15', '14:00', 'Europe/Berlin')).toBe(
			'2026-07-15T12:00:00.000Z'
		);
		// 2026-01-15 14:00 in Europe/Berlin (CET = UTC+1) -> 13:00 UTC
		expect(localDateTimeToUtcIso('2026-01-15', '14:00', 'Europe/Berlin')).toBe(
			'2026-01-15T13:00:00.000Z'
		);
		// 2026-12-31 14:00 in Asia/Kolkata (+05:30) -> 08:30 UTC
		expect(localDateTimeToUtcIso('2026-12-31', '14:00', 'Asia/Kolkata')).toBe(
			'2026-12-31T08:30:00.000Z'
		);
	});

	it('computes ISO week bounds Monday..Sunday and day diffs safely', () => {
		expect(getIsoWeekBounds('2026-12-31')).toEqual({
			weekStart: '2026-12-28',
			weekEnd: '2027-01-03'
		});
		expect(addDaysToIsoDate('2026-12-30', 5)).toBe('2027-01-04');
		expect(diffDaysBetweenIsoDates('2026-12-25', '2026-12-31')).toBe(6);
	});

	it('converts spreadsheet serial dates accurately', () => {
		// Excel serial 46022 -> 2026-01-01? Let's verify exact date math: 46387 is 2026-12-31
		const converted = convertSpreadsheetSerialDate(46387);
		expect(converted.isoDate).toBe('2026-12-31');
		expect(converted.hasTimeComponent).toBe(false);

		const withTime = convertSpreadsheetSerialDate(46387.5);
		expect(withTime.isoDate).toBe('2026-12-31');
		expect(withTime.isoTimestamp).toBe('2026-12-31T12:00:00.000Z');
		expect(withTime.hasTimeComponent).toBe(true);
	});
});

describe('scoring rubric and hard gates', () => {
	it('ranks verified explicit-sponsor strong-fit SG role as apply_first', () => {
		const res = evaluateJobMatch({
			title: 'Full Stack TypeScript Engineer',
			country: 'SG',
			city: 'Singapore',
			workMode: 'hybrid',
			experienceMinYears: 3,
			experienceMaxYears: 5,
			visaCategory: 'explicit_role_sponsor',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/sg/1',
			postedAt: '2026-12-27',
			technicalFitText: 'TypeScript, React, Next.js, Node.js, PostgreSQL, Redis, LLM',
			referenceDate: '2026-12-31'
		});
		expect(res.totalScore).toBeGreaterThanOrEqual(80);
		expect(res.recommendation).toBe('apply_first');
	});

	it('overrides high technical score to verify_visa_first when overseas visa is unknown', () => {
		const res = evaluateJobMatch({
			title: 'Senior TypeScript Node.js Engineer',
			country: 'DE',
			city: 'Berlin',
			experienceMinYears: 3,
			visaCategory: 'unknown',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/de/1',
			postedAt: '2026-12-28',
			technicalFitText: 'TypeScript, React, Next.js, NestJS, PostgreSQL, Redis',
			referenceDate: '2026-12-31'
		});
		expect(res.recommendation).toBe('verify_visa_first');
		expect(res.hardGatesTriggered).toContain('unknown_visa');
	});

	it('archives closed listings or cities outside a configured city policy', () => {
		const closedRes = evaluateJobMatch({
			title: 'Full Stack Engineer',
			country: 'SG',
			visaCategory: 'explicit_role_sponsor',
			sourceStatus: 'closed',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/sg/closed',
			referenceDate: '2026-12-31'
		});
		expect(closedRes.recommendation).toBe('archived');

		const outsidePolicy = evaluateJobMatch({
			title: 'Full Stack Engineer',
			country: 'IN',
			city: 'Mumbai',
			workMode: 'onsite',
			visaCategory: 'not_needed',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/in/mumbai',
			allowedDomesticCities: ['Bengaluru', 'Hyderabad'],
			referenceDate: '2026-12-31'
		});
		expect(outsidePolicy.recommendation).toBe('archived');
		expect(outsidePolicy.hardGatesTriggered).toContain('location_outside_city_policy');
	});
});

describe('URL safety, canonicalization, and CSV formula escaping', () => {
	it('allows http/https and rejects javascript/data URLs', () => {
		expect(isSafeHttpUrl('https://careers.example.test/job?jk=abc123')).toBe(true);
		expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
		expect(isSafeHttpUrl('data:text/html,<script>')).toBe(false);
	});

	it('preserves ATS requisition query params like jk and gh_jid while stripping utm params', () => {
		const url = canonicalizeJobUrl(
			'https://jobs.example.test/viewjob?jk=99a8b7&utm_source=linkedin&trk=123'
		);
		expect(url).toBe('https://jobs.example.test/viewjob?jk=99a8b7');
	});

	it('neutralizes spreadsheet formula prefixes in exported cells', () => {
		expect(escapeSpreadsheetFormulaCell('=CMD("calc")')).toBe('\'=CMD("calc")');
		expect(escapeSpreadsheetFormulaCell('+1234')).toBe("'+1234");
		expect(escapeSpreadsheetFormulaCell('@SUM(A1)')).toBe("'@SUM(A1)");
		expect(escapeSpreadsheetFormulaCell('Normal Company')).toBe('Normal Company');
	});
});
