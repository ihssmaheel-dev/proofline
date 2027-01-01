import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureOwnerUser } from '../src/lib/server/auth/owner';
import { createDbClient, ensurePragmas } from '../src/lib/server/db/client';
import { commitImportRun, runImportDryRun } from '../src/lib/server/imports/engine';
import { parseImportBuffer } from '../src/lib/server/imports/workbook';

async function main() {
	const args = process.argv.slice(2);
	const fileArg = args.find((a) => !a.startsWith('--'));
	const commitMode = args.includes('--commit');
	const sheetArg = args.find((a) => a.startsWith('--sheet='))?.split('=')[1];

	if (!fileArg) {
		console.error(
			'Usage: pnpm run import:sheet -- <path-to-xlsx|csv|json> [--sheet=TabName] [--commit]'
		);
		process.exit(1);
	}

	const absPath = path.resolve(fileArg);
	const buffer = await fs.readFile(absPath);
	const fileName = path.basename(absPath);

	const db = createDbClient({
		url: process.env.DATABASE_URL || 'file:local.db',
		authToken: process.env.DATABASE_AUTH_TOKEN || undefined
	});
	await ensurePragmas(db);

	const owner = await ensureOwnerUser(db, {
		email: process.env.OWNER_EMAIL || 'owner@example.invalid',
		name: process.env.OWNER_NAME || 'Owner'
	});

	const parsed = await parseImportBuffer(buffer, fileName, sheetArg);
	const report = await runImportDryRun(db, owner.id, {
		sourceName: fileName,
		sourceFormat: parsed.format,
		sheets: parsed.sheets
	});

	console.log('=== DRY RUN REPORT ===');
	console.log(JSON.stringify(report, null, 2));

	if (commitMode) {
		const commitRes = await commitImportRun(
			db,
			{
				userId: owner.id,
				actorType: 'cli',
				actorId: 'import-cli',
				requestId: crypto.randomUUID()
			},
			report.importRunId,
			{ backupConfirmed: true }
		);
		console.log('=== COMMIT & RECONCILIATION REPORT ===');
		console.log(JSON.stringify(commitRes, null, 2));
	} else {
		console.log(
			'Dry-run complete (no career records modified). Pass --commit to execute transaction.'
		);
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
