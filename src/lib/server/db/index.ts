import { DATABASE_AUTH_TOKEN, DATABASE_URL } from '$app/env/private';
import { createDbClient, type DbClient } from './client';

let cachedDb: DbClient | null = null;

export function getDb(): DbClient {
	if (!cachedDb) {
		cachedDb = createDbClient({
			url: DATABASE_URL,
			authToken: DATABASE_AUTH_TOKEN
		});
	}
	return cachedDb;
}

export const db: DbClient = new Proxy({} as DbClient, {
	get(_target, prop, receiver) {
		const instance = getDb();
		const value: unknown = Reflect.get(instance, prop, receiver);
		if (typeof value === 'function') {
			return (...args: unknown[]): unknown => Reflect.apply(value, instance, args);
		}
		return value;
	}
});

export type { DbClient };
