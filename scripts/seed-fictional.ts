import { createDbClient, ensurePragmas } from '../src/lib/server/db/client';
import { seedFictionalWorkspace } from '../src/lib/server/db/seed';

async function main() {
	const url = process.env.DATABASE_URL || 'file:local.db';
	const authToken = process.env.DATABASE_AUTH_TOKEN || undefined;
	const db = createDbClient({ url, authToken });
	await ensurePragmas(db);

	const result = await seedFictionalWorkspace(db, {
		email: process.env.OWNER_EMAIL || 'owner@example.invalid',
		name: process.env.OWNER_NAME || 'Owner'
	});

	console.log(JSON.stringify(result, null, 2));
	process.exit(0);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
