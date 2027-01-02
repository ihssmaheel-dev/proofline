import crypto from 'node:crypto';
import { json, type RequestEvent } from '@sveltejs/kit';
import { ZodError } from 'zod';
import { findIdempotencyRecord, saveIdempotencyRecord } from '#lib/server/audit/audit';
import { checkMemoryRateLimit, checkRateLimit } from '#lib/server/audit/rate-limit';
import { hasRequiredScope } from '#lib/server/auth/credentials';
import { db } from '#lib/server/db';
import type { ApiScope } from '#lib/server/db/schema';
import { DomainError } from '#lib/server/domain/errors';

const MAX_JSON_BODY_BYTES = 512 * 1024; // 512 KiB

export async function requireApiAuth(
	event: RequestEvent,
	requiredScope: ApiScope,
	options: { isWrite?: boolean } = {}
): Promise<NonNullable<App.Locals['actor']>> {
	const actor = event.locals.actor;
	if (!actor) {
		throw new DomainError('UNAUTHORIZED', 'Authentication required.');
	}
	if (!hasRequiredScope(actor, requiredScope)) {
		throw new DomainError('FORBIDDEN', `Missing required scope: ${requiredScope}`);
	}
	const bucketKey = `api:${options.isWrite ? 'write' : 'read'}:${actor.actorId}`;
	// Avoid burning Turso DB writes on high-frequency owner UI reads (e.g. Command Palette typing);
	// keep DB-backed fixed-window limits on all writes and external bearer clients.
	const limit =
		!options.isWrite && actor.actorType === 'owner'
			? checkMemoryRateLimit(bucketKey, 120, 60)
			: await checkRateLimit(db, bucketKey, options.isWrite ? 45 : 120, 60);
	if (!limit.allowed) {
		throw new DomainError('RATE_LIMITED', 'Rate limit exceeded. Retry shortly.');
	}
	return actor;
}

export async function readJsonBody(event: RequestEvent): Promise<unknown> {
	const contentLength = Number(event.request.headers.get('content-length') ?? '0');
	if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
		throw new DomainError('PAYLOAD_TOO_LARGE', 'JSON request body exceeds 512 KiB limit.');
	}

	let rawText = '';
	if (event.request.body) {
		const reader = event.request.body.getReader();
		const decoder = new TextDecoder('utf-8');
		let totalBytes = 0;
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			totalBytes += value.byteLength;
			if (totalBytes > MAX_JSON_BODY_BYTES) {
				await reader.cancel('Body exceeded 512 KiB limit').catch(() => undefined);
				throw new DomainError('PAYLOAD_TOO_LARGE', 'JSON request body exceeds 512 KiB limit.');
			}
			rawText += decoder.decode(value, { stream: true });
		}
		rawText += decoder.decode();
	} else {
		rawText = await event.request.text();
		if (Buffer.byteLength(rawText, 'utf8') > MAX_JSON_BODY_BYTES) {
			throw new DomainError('PAYLOAD_TOO_LARGE', 'JSON request body exceeds 512 KiB limit.');
		}
	}

	if (!rawText.trim()) return {};
	try {
		return JSON.parse(rawText) as unknown;
	} catch {
		throw new DomainError('VALIDATION', 'Malformed JSON body.');
	}
}

export function apiErrorResponse(err: unknown, requestId: string): Response {
	if (err instanceof DomainError) {
		return json(
			{
				error: err.message,
				code: err.code,
				details: err.details ?? undefined,
				requestId
			},
			{ status: err.status }
		);
	}
	if (err instanceof ZodError) {
		return json(
			{
				error: 'Validation failed',
				code: 'VALIDATION',
				issues: err.issues,
				requestId
			},
			{ status: 422 }
		);
	}
	return json(
		{
			error: 'Internal server error',
			code: 'INTERNAL_ERROR',
			requestId
		},
		{ status: 500 }
	);
}

export async function runWithIdempotency(
	event: RequestEvent,
	userId: string,
	routeKey: string,
	rawBody: unknown,
	executor: () => Promise<{ status: number; body: unknown }>
): Promise<Response> {
	const idemKey = event.request.headers.get('idempotency-key')?.trim();
	if (!idemKey) {
		const res = await executor();
		return json(res.body, { status: res.status });
	}

	const requestHash = crypto
		.createHash('sha256')
		.update(JSON.stringify(rawBody ?? {}))
		.digest('hex');

	const existing = await findIdempotencyRecord(db, userId, routeKey, idemKey);
	if (existing) {
		if (existing.requestHash !== requestHash) {
			return json(
				{
					error: 'Idempotency-Key reused with a different request payload.',
					code: 'CONFLICT',
					requestId: event.locals.requestId
				},
				{ status: 409 }
			);
		}
		return json(JSON.parse(existing.responseBodyJson) as unknown, {
			status: existing.responseStatus
		});
	}

	const res = await executor();
	await saveIdempotencyRecord(db, {
		userId,
		routeKey,
		idempotencyKey: idemKey,
		requestHash,
		responseStatus: res.status,
		responseBody: res.body
	});
	return json(res.body, { status: res.status });
}
