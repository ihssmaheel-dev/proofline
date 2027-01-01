import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

export type DbClient = LibSQLDatabase<typeof schema> & { $client: Client };
export type DbExecutor = Pick<DbClient, 'select' | 'insert' | 'update' | 'delete'>;

export function createDbClient(options: { url: string; authToken?: string }): DbClient {
	if (!options.url) {
		throw new Error('DATABASE_URL is required to create a database client');
	}
	const client = createClient({
		url: options.url,
		authToken: options.authToken || undefined
	});
	return drizzle(client, { schema });
}

export async function ensurePragmas(db: DbClient): Promise<void> {
	await db.$client.execute('PRAGMA foreign_keys = ON;');
}
