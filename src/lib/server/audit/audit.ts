import crypto from 'node:crypto';
import { and, desc, eq, gt } from 'drizzle-orm';
import type { DbExecutor } from '../db/client';
import { auditLog, idempotencyKeys, type ActorType } from '../db/schema';
import { redactValue } from './logger';

type DbLike = DbExecutor;

export interface AuditEntryInput {
	userId: string;
	actorType: ActorType;
	actorId: string;
	action: string;
	entityType: string;
	entityId: string;
	requestId: string;
	sourceAttribution?: string | null;
	changedFields?: string[];
	before?: unknown;
	after?: unknown;
	result?: 'ok' | 'conflict' | 'rejected' | 'error';
}

export async function writeAuditLog(db: DbLike, input: AuditEntryInput): Promise<string> {
	const id = crypto.randomUUID();
	await db.insert(auditLog).values({
		id,
		userId: input.userId,
		actorType: input.actorType,
		actorId: input.actorId,
		action: input.action,
		entityType: input.entityType,
		entityId: input.entityId,
		requestId: input.requestId,
		sourceAttribution: input.sourceAttribution ?? null,
		changedFieldsJson: JSON.stringify(input.changedFields ?? []),
		beforeRedactedJson:
			input.before === undefined ? null : JSON.stringify(redactValue(input.before)),
		afterRedactedJson: input.after === undefined ? null : JSON.stringify(redactValue(input.after)),
		result: input.result ?? 'ok'
	});
	return id;
}

export async function listAuditEntries(
	db: DbLike,
	userId: string,
	options: { entityType?: string; entityId?: string; limit?: number } = {}
) {
	const limit = Math.min(200, Math.max(1, options.limit ?? 50));
	const conditions = [eq(auditLog.userId, userId)];
	if (options.entityType) conditions.push(eq(auditLog.entityType, options.entityType));
	if (options.entityId) conditions.push(eq(auditLog.entityId, options.entityId));

	return db
		.select()
		.from(auditLog)
		.where(and(...conditions))
		.orderBy(desc(auditLog.createdAt))
		.limit(limit);
}

export async function findIdempotencyRecord(
	db: DbLike,
	userId: string,
	routeKey: string,
	idempotencyKey: string
) {
	const nowIso = new Date().toISOString();
	const rows = await db
		.select()
		.from(idempotencyKeys)
		.where(
			and(
				eq(idempotencyKeys.userId, userId),
				eq(idempotencyKeys.routeKey, routeKey),
				eq(idempotencyKeys.idempotencyKey, idempotencyKey),
				gt(idempotencyKeys.expiresAt, nowIso)
			)
		)
		.limit(1);
	return rows[0] ?? null;
}

export async function saveIdempotencyRecord(
	db: DbLike,
	params: {
		userId: string;
		routeKey: string;
		idempotencyKey: string;
		requestHash: string;
		responseStatus: number;
		responseBody: unknown;
	}
) {
	const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
	await db
		.insert(idempotencyKeys)
		.values({
			userId: params.userId,
			routeKey: params.routeKey,
			idempotencyKey: params.idempotencyKey,
			requestHash: params.requestHash,
			responseStatus: params.responseStatus,
			responseBodyJson: JSON.stringify(params.responseBody),
			expiresAt
		})
		.onConflictDoNothing();
}

export function hashRequestPayload(payload: unknown): string {
	return crypto
		.createHash('sha256')
		.update(JSON.stringify(payload ?? {}))
		.digest('hex');
}
