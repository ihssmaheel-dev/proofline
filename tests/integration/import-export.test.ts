import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { ensureOwnerUser } from '../../src/lib/server/auth/owner';
import {
	applications,
	jobs,
	prepAttempts,
	prepItemVersions,
	prepItems,
	reviewQueue
} from '../../src/lib/server/db/schema';
import { parseCsvMatrix, serializeCsv } from '../../src/lib/server/imports/csv';
import { commitImportRun, runImportDryRun } from '../../src/lib/server/imports/engine';
import { buildWorkspaceJsonBackup, exportEntityCsv } from '../../src/lib/server/imports/exporter';
import {
	commitPreparationImport,
	previewPreparationImport,
	recordPrepAttempt
} from '../../src/lib/server/domain/preparation';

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

	it('previews, commits idempotently, preserves attempt history on content changes, and backs up prep entities', async () => {
		const ownerActor = {
			userId,
			actorType: 'owner' as const,
			actorId: userId,
			requestId: crypto.randomUUID()
		};

		// Strictly fictional 30-day multi-category bank matching 60 Q&A + 30 English + 30 Coding = 120 items
		const days = Array.from({ length: 30 }, (_, idx) => {
			const day = idx + 1;
			const pad = String(day).padStart(2, '0');
			return {
				day,
				theme: day % 2 === 1 ? 'Backend Architecture' : 'Platform Engineering',
				interview: [
					{
						id: `HR-D${pad}`,
						category: 'behavioral' as const,
						question: `Day ${day} fictional behavioral prompt about cross-team delivery.`,
						suggestedAnswer: `Sample STAR response for fictional day ${day}.`,
						followUp: `What measurable trade-off did you evaluate on day ${day}?`
					},
					{
						id: `TECH-D${pad}`,
						category: 'technical' as const,
						question: `Day ${day} fictional technical prompt on resilient distributed services.`,
						suggestedAnswer: `Use bounded retries, idempotency keys, and clear SLO boundaries.`,
						followUp: `How do you detect silent partial failure?`
					}
				],
				english: {
					id: `EN-D${pad}`,
					minutes: 8,
					task: `Day ${day}: Summarize an architecture trade-off clearly in 90 seconds.`,
					completion: 'Pause cleanly after each transition without filler words.'
				},
				coding: {
					id: `CODE-D${pad}`,
					minutes: 20,
					language: 'TypeScript',
					prompt: `Day ${day}: Implement a sliding-window rate limit counter check.`,
					examples: 'limit=2, events=[1,2,3] -> [true,true,false]',
					rule: 'Handle equal boundary timestamps without off-by-one drift.'
				}
			};
		});

		const bank = {
			schemaVersion: 1,
			scope: 'Fictional 30-day test bank',
			days
		};

		const preview1 = await previewPreparationImport(db, ownerActor, {
			sourceName: 'fictional-bank.json',
			bank
		});
		expect(preview1.totalItems).toBe(120);
		expect(preview1.countsByCategory).toEqual({
			behavioral: 30,
			technical: 30,
			english: 30,
			coding: 30
		});
		expect(preview1.createdCount).toBe(120);
		expect(preview1.updatedCount).toBe(0);
		expect(preview1.unchangedCount).toBe(0);

		const commit1 = await commitPreparationImport(db, ownerActor, {
			previewId: preview1.previewId,
			checksum: preview1.checksum,
			backupConfirmed: true,
			operationId: 'op-commit-1'
		});
		expect(commit1.alreadyCommitted).toBe(false);
		expect(commit1.createdCount).toBe(120);
		expect(commit1.backupExportId).toMatch(/^[0-9a-f]{16,}$/i);

		// Replay same commit operationId returns exact idempotent cached response
		const commit1Replay = await commitPreparationImport(db, ownerActor, {
			previewId: preview1.previewId,
			checksum: preview1.checksum,
			backupConfirmed: true,
			operationId: 'op-commit-1'
		});
		expect(commit1Replay).toMatchObject({
			alreadyCommitted: false,
			importRunId: commit1.importRunId,
			createdCount: 120
		});

		// Re-committing same already-committed preview with a new operationId reports alreadyCommitted: true
		const commit1Second = await commitPreparationImport(db, ownerActor, {
			previewId: preview1.previewId,
			checksum: preview1.checksum,
			backupConfirmed: true,
			operationId: 'op-commit-1b'
		});
		expect(commit1Second.alreadyCommitted).toBe(true);

		// Repeat identical preview detects 120 unchanged items and no duplicate rows
		const preview2 = await previewPreparationImport(db, ownerActor, {
			sourceName: 'fictional-bank.json',
			bank
		});
		expect(preview2.createdCount).toBe(0);
		expect(preview2.updatedCount).toBe(0);
		expect(preview2.unchangedCount).toBe(120);

		// Record owner practice attempt on HR-D01 before revising its content
		const [hrItem] = await db.select().from(prepItems).where(eq(prepItems.stableId, 'HR-D01'));
		expect(hrItem).toBeDefined();
		const attempt = await recordPrepAttempt(db, ownerActor, {
			prepItemId: hrItem.id,
			responseText: 'My day 1 structured behavioral answer.',
			revealedAnswer: true,
			followUpNotes: 'Evaluated latency vs memory trade-off.',
			resultStatus: 'completed',
			confidence: 4,
			minutesSpent: 7
		});
		expect(attempt.contentVersion).toBe(1);

		// Update HR-D01 in bank and preview again
		const updatedDays = days.map((d) =>
			d.day === 1
				? {
						...d,
						interview: d.interview.map((q) =>
							q.id === 'HR-D01'
								? { ...q, suggestedAnswer: 'Updated v2 suggested answer referencing telemetry.' }
								: q
						)
					}
				: d
		);
		const preview3 = await previewPreparationImport(db, ownerActor, {
			sourceName: 'fictional-bank-v2.json',
			bank: { ...bank, days: updatedDays }
		});
		expect(preview3.updatedCount).toBe(1);
		expect(preview3.unchangedCount).toBe(119);
		expect(preview3.changedItems).toHaveLength(1);
		expect(preview3.changedItems[0]).toMatchObject({
			stableId: 'HR-D01',
			currentVersion: 1,
			nextVersion: 2,
			preservesAttemptHistory: true
		});

		const commit3 = await commitPreparationImport(db, ownerActor, {
			previewId: preview3.previewId,
			checksum: preview3.checksum,
			backupConfirmed: true,
			operationId: 'op-commit-3'
		});
		expect(commit3.updatedCount).toBe(1);

		// Verify 120 items total (no duplicates), v2 created, and original v1 attempt preserved intact
		const allItems = await db.select().from(prepItems).where(eq(prepItems.userId, userId));
		const versions = await db
			.select()
			.from(prepItemVersions)
			.where(eq(prepItemVersions.userId, userId));
		const attempts = await db.select().from(prepAttempts).where(eq(prepAttempts.userId, userId));
		expect(allItems).toHaveLength(120);
		expect(versions).toHaveLength(121);
		expect(attempts).toHaveLength(1);
		expect(attempts[0].contentVersion).toBe(1);
		expect(attempts[0].responseText).toBe('My day 1 structured behavioral answer.');

		// Verify workspace JSON backup includes prep tables cleanly
		const backup = await buildWorkspaceJsonBackup(db, userId);
		expect(backup.schemaVersion).toBe('1.1');
		expect(backup.counts.prepItems).toBe(120);
		expect(backup.counts.prepAttempts).toBe(1);
		expect(backup.data.prepItems).toHaveLength(120);
		expect(backup.data.prepItemVersions).toHaveLength(121);
		expect(backup.data.prepAttempts).toHaveLength(1);
	});
});
