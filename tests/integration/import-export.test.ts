import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { ensureOwnerUser } from '../../src/lib/server/auth/owner';
import { applications, jobs, reviewQueue } from '../../src/lib/server/db/schema';
import { parseCsvMatrix, serializeCsv } from '../../src/lib/server/imports/csv';
import { commitImportRun, runImportDryRun } from '../../src/lib/server/imports/engine';
import { exportEntityCsv } from '../../src/lib/server/imports/exporter';

let db: DbClient;
let userId: string;

beforeEach(async () => {
	db = createDbClient({ url: ':memory:' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	const owner = await ensureOwnerUser(db, {
		email: 'import.owner@example.test',
		name: 'Import Owner'
	});
	userId = owner.id;
});

describe('Spreadsheet import dry-run, commit, idempotency, and safe export', () => {
	it('parses RFC4180 CSV with quoted commas/newlines and escapes formulas on export', () => {
		const raw = 'Company,Notes\r\n"Acme, Inc.","Line 1\nLine 2 ""quoted"""\r\n';
		const matrix = parseCsvMatrix(raw);
		expect(matrix).toHaveLength(2);
		expect(matrix[1][0]).toBe('Acme, Inc.');
		expect(matrix[1][1]).toBe('Line 1\nLine 2 "quoted"');

		const out = serializeCsv(['Company', 'Notes'], [['Acme', '=HYPERLINK("http://bad","x")']]);
		expect(out).toContain("'=HYPERLINK");
	});

	it('performs dry-run, detects formulas/missing IDs, commits idempotently, and reconciles counts', async () => {
		const sheets: Record<string, unknown[][]> = {
			Dashboard: [['Summary Formula Output', 999]],
			Opportunities: [
				['Meta row 1'],
				['Meta row 2'],
				['Meta row 3'],
				['Meta row 4'],
				['Meta row 5'],
				[
					'Opportunity ID',
					'Company',
					'Role',
					'Country',
					'Location / mode',
					'Visa evidence',
					'Technical fit',
					'Job / application URL',
					'Posted / freshness',
					'Personal notes'
				],
				[
					'OPP-001',
					'Northstar Demo',
					'Full Stack Engineer',
					'SG',
					'Singapore · hybrid',
					'Confirmed EP sponsorship',
					'TypeScript, React, Node.js',
					'https://careers.example.test/northstar/opp-1',
					46387,
					'Owner note kept'
				],
				[
					'',
					'Namla',
					'Backend Engineer',
					'AE',
					'Dubai',
					'Unknown',
					'Node.js, PostgreSQL',
					'javascript:alert(1)',
					'2026-12-20',
					'=CMD("calc")'
				]
			],
			Applications: [
				['Meta 1'],
				['Meta 2'],
				['Meta 3'],
				['Meta 4'],
				['Meta 5'],
				[
					'Application ID',
					'Company',
					'Job title',
					'Country',
					'Status',
					'Job URL',
					'Applied date',
					'Notes'
				],
				[
					'APP-001',
					'Northstar Demo',
					'Full Stack Engineer',
					'SG',
					'Applied',
					'https://careers.example.test/northstar/opp-1',
					46387,
					'Applied cleanly'
				],
				[
					'',
					'Legacy Co',
					'TypeScript Developer',
					'IN',
					'Screening',
					'https://careers.example.test/legacy/1',
					'2026-12-22',
					'Legacy manual row lacking ID'
				]
			]
		};

		const dryRun1 = await runImportDryRun(db, userId, {
			sourceName: 'fictional-migration.json',
			sourceFormat: 'json',
			sheets
		});

		expect(dryRun1.skippedDerivedSheets).toEqual(['Dashboard']);
		expect(dryRun1.totals.totalRows).toBe(4);
		expect(dryRun1.totals.newCount).toBe(4);
		expect(dryRun1.totals.reviewCount).toBe(2); // 1 opp + 1 app missing legacy ID
		expect(dryRun1.totals.formulaWarnings).toBe(1);
		expect(dryRun1.totals.unsafeUrlWarnings).toBe(1);

		const commitRes = await commitImportRun(
			db,
			{ userId, actorType: 'cli', actorId: 'test', requestId: crypto.randomUUID() },
			dryRun1.importRunId,
			{ backupConfirmed: true }
		);
		expect(commitRes.alreadyCommitted).toBe(false);
		expect(commitRes.backupExportId).toMatch(/^bak-/);

		const dbJobs = await db.select().from(jobs).where(eq(jobs.userId, userId));
		const dbApps = await db.select().from(applications).where(eq(applications.userId, userId));
		const dbReview = await db.select().from(reviewQueue).where(eq(reviewQueue.userId, userId));
		expect(dbJobs).toHaveLength(2);
		expect(dbApps).toHaveLength(2);
		expect(dbReview).toHaveLength(2);

		// Verify unsafe javascript: URL was dropped and formula preserved as plain string
		const namla = dbJobs.find((j) => j.title === 'Backend Engineer');
		expect(namla?.officialUrl).toBeNull();
		expect(namla?.manualNotes).toBe('=CMD("calc")');

		// Verify exported CSV escapes the formula safely
		const csvOut = await exportEntityCsv(db, userId, 'jobs');
		expect(csvOut.csv).toContain("'=CMD");

		// Idempotent re-dry-run reports 0 new and 0 updated
		const dryRun2 = await runImportDryRun(db, userId, {
			sourceName: 'fictional-migration.json',
			sourceFormat: 'json',
			sheets
		});
		expect(dryRun2.totals.newCount).toBe(0);
		expect(dryRun2.totals.updatedCount).toBe(0);
		expect(dryRun2.totals.unchangedCount).toBe(4);
	});
});
