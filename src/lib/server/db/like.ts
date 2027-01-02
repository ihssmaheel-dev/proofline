import { sql, type SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const MAX_SEARCH_QUERY_CHARS = 120;

/**
 * Escapes SQL LIKE wildcards (`%`, `_`, `!`) and clamps user search length
 * so `%` or `_` inputs never degrade into full-table wildcard scans.
 */
export function escapeLikePattern(raw: string): string {
	return raw.trim().slice(0, MAX_SEARCH_QUERY_CHARS).replace(/[!%_]/g, '!$&');
}

export function containsLike(column: AnySQLiteColumn, rawQuery: string): SQL {
	const pattern = `%${escapeLikePattern(rawQuery)}%`;
	return sql`${column} LIKE ${pattern} ESCAPE '!'`;
}
