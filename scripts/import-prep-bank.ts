import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureOwnerUser } from '../src/lib/server/auth/owner';
import { createDbClient, ensurePragmas } from '../src/lib/server/db/client';
import {
	commitPreparationImport,
	previewPreparationImport
} from '../src/lib/server/domain/preparation';
import { prepBankJsonSchema } from '../src/lib/validation';

async function main() {
	const args = process.argv.slice(2);
	const fileArg = args.find((a) => !a.startsWith('--'));
	const commitMode = args.includes('--commit');

	if (!fileArg) {
		console.error('Usage: pnpm run import:prep -- <path-to-interview-bank.json> [--commit]');
		process.exit(1);
	}

	const absPath = path.resolve(fileArg);
	const rawText = await fs.readFile(absPath, 'utf8');
	const parsedBank = prepBankJsonSchema.parse(JSON.parse(rawText) as unknown);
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

	const actor = {
		userId: owner.id,
		actorType: 'cli' as const,
		actorId: 'prep-import-cli',
		requestId: crypto.randomUUID()
	};

	const preview = await previewPreparationImport(db, actor, {
		sourceName: fileName,
		bank: parsedBank
	});

	console.log('=== PREPARATION IMPORT PREVIEW ===');
	console.log(JSON.stringify(preview, null, 2));

	if (commitMode) {
		const committed = await commitPreparationImport(db, actor, {
			previewId: preview.previewId,
			checksum: preview.checksum,
			backupConfirmed: true,
			operationId: `cli:${preview.previewId}`
		});
		console.log('=== PREPARATION IMPORT COMMIT ===');
		console.log(JSON.stringify(committed, null, 2));
	} else {
		console.log('Dry-run preview only. Pass --commit to persist preparation items.');
	}
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
