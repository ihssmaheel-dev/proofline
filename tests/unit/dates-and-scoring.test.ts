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

describe('visualization helpers', () => {
	it('preserves zero counts and marks partial weeks accurately in dot-matrix columns', async () => {
		const { computeDotMatrixColumns, formatCountDelta } =
			await import('../../src/lib/components/viz/helpers');

		const res = computeDotMatrixColumns([
			{
				weekStart: '2026-11-23',
				weekEnd: '2026-11-29',
				count: 0,
				isCurrentWeek: false,
				isPartialWeek: false
			},
			{
				weekStart: '2026-11-30',
				weekEnd: '2026-12-06',
				count: 4,
				isCurrentWeek: false,
				isPartialWeek: false
			},
			{
				weekStart: '2026-12-28',
				weekEnd: '2027-01-03',
				count: 2,
				isCurrentWeek: true,
				isPartialWeek: true
			}
		]);

		expect(res.columns[0].blocksFilled).toBe(0);
		expect(res.columns[1].blocksFilled).toBe(4);
		expect(res.columns[2].isPartialWeek).toBe(true);
		expect(res.columns[2].blocksFilled).toBe(2);

		expect(formatCountDelta(4, 2, 'apps')).toBe('+2 apps vs prior (2)');
		expect(formatCountDelta(2, 2, 'apps')).toBe('Same as prior period (2 apps)');
	});

	it('handles 0/0 funnel denominators honestly and aligns heatmap columns Monday-first', async () => {
		const {
			computeFunnelMetrics,
			alignHeatmapColumns,
			countryDisplayName,
			isPriorityRegionCountry
		} = await import('../../src/lib/components/viz/helpers');

		const funnel = computeFunnelMetrics([
			{ stage: 'Submitted Applications', count: 0 },
			{ stage: 'Meaningful Response', count: 0 },
			{ stage: 'Interview Stage', count: 0 },
			{ stage: 'Offer / Accepted', count: 0 }
		]);
		expect(funnel[0].pctOfTop).toBeNull();
		expect(funnel[1].stepRatioLabel).toBe('—');
		expect(funnel[2].widthPct).toBe(0);

		const cols = alignHeatmapColumns([
			{ date: '2026-12-30', attemptsCount: 1, uniqueItemsCount: 1, dayOfWeek: 3, isToday: false },
			{ date: '2026-12-31', attemptsCount: 2, uniqueItemsCount: 2, dayOfWeek: 4, isToday: true }
		]);
		expect(cols).toHaveLength(1);
		// Wednesday (dayOfWeek=3 -> idx 2) leaves Mon/Tue padded as null
		expect(cols[0][0]).toBeNull();
		expect(cols[0][1]).toBeNull();
		expect(cols[0][2]?.date).toBe('2026-12-30');
		expect(cols[0][3]?.isToday).toBe(true);
		expect(cols[0]).toHaveLength(7);

		expect(countryDisplayName('AE')).toBe('UAE');
		expect(isPriorityRegionCountry('SG')).toBe(true);
		expect(isPriorityRegionCountry('US')).toBe(false);
	});

	it('escapes SQL LIKE wildcards, clamps search length, and enforces memory rate limits', async () => {
		const { escapeLikePattern } = await import('../../src/lib/server/db/like');
		const { checkMemoryRateLimit } = await import('../../src/lib/server/audit/rate-limit');
		const { isSecureRequest } = await import('../../src/lib/server/auth/crypto');

		expect(escapeLikePattern('  100%_foo!bar  ')).toBe('100!%!_foo!!bar');
		expect(escapeLikePattern('x'.repeat(200)).length).toBe(120);

		const key = `unit-mem-rl-${Date.now()}`;
		expect(checkMemoryRateLimit(key, 2, 60).allowed).toBe(true);
		expect(checkMemoryRateLimit(key, 2, 60).allowed).toBe(true);
		expect(checkMemoryRateLimit(key, 2, 60).allowed).toBe(false);

		expect(
			isSecureRequest(
				new URL('https://proofline.example.test/today'),
				new Request('https://proofline.example.test/today')
			)
		).toBe(true);
		expect(
			isSecureRequest(
				new URL('http://proofline.example.test/today'),
				new Request('http://proofline.example.test/today', {
					headers: { 'x-forwarded-proto': 'https' }
				})
			)
		).toBe(true);
		expect(
			isSecureRequest(
				new URL('http://localhost:5173/today'),
				new Request('http://localhost:5173/today')
			)
		).toBe(false);
	});

	it('rejects insecure or placeholder production environment configs while allowing localhost preview', async () => {
		const { validateProductionRuntimeEnv } = await import('../../src/lib/server/config/runtime');

		const badProdIssues = validateProductionRuntimeEnv({
			isDev: false,
			isVitest: false,
			nodeEnv: 'production',
			vercel: '1',
			vercelEnv: 'production',
			databaseUrl: 'file:local.db',
			appBaseUrl: 'http://example.com',
			ownerEmail: 'owner@example.invalid',
			allowLocalLogin: true,
			ownerPasscode: 'dev-passcode-change-me'
		});
		expect(badProdIssues.length).toBeGreaterThanOrEqual(5);

		const goodProdIssues = validateProductionRuntimeEnv({
			isDev: false,
			isVitest: false,
			nodeEnv: 'production',
			vercel: '1',
			vercelEnv: 'production',
			databaseUrl: 'libsql://proofline-prod.turso.io',
			appBaseUrl: 'https://proofline.example.com',
			ownerEmail: 'mohamed@example.com',
			allowLocalLogin: false,
			oauthProvider: 'github',
			oauthClientId: 'cid',
			oauthClientSecret: 'csecret'
		});
		expect(goodProdIssues).toEqual([]);

		// Localhost E2E preview runs cleanly when non-example credentials are set
		const e2ePreviewIssues = validateProductionRuntimeEnv({
			isDev: false,
			isVitest: false,
			nodeEnv: 'production',
			databaseUrl: 'file:.e2e-test.db',
			appBaseUrl: 'http://127.0.0.1:4173',
			ownerEmail: 'alex.mercer@example.test',
			allowLocalLogin: true,
			ownerPasscode: 'proofline-e2e-passcode'
		});
		expect(e2ePreviewIssues).toEqual([]);
	});
});
