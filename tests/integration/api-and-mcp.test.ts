import { beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { RequestEvent } from '@sveltejs/kit';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { ensureOwnerUser } from '../../src/lib/server/auth/owner';
import {
	createApiCredential,
	resolveBearerCredentialActor,
	revokeApiCredential,
	verifyMcpOAuthToken
} from '../../src/lib/server/auth/credentials';
import { checkRateLimit } from '../../src/lib/server/audit/rate-limit';
import { redactValue } from '../../src/lib/server/audit/logger';
import { apiCredentials, jobs, users } from '../../src/lib/server/db/schema';

const dbHolder = vi.hoisted(() => ({
	current: null as DbClient | null
}));

vi.mock('#lib/server/db', () => {
	const proxy = new Proxy(
		{},
		{
			get(_target, prop, receiver) {
				if (!dbHolder.current) {
					throw new Error('Test DB not initialized');
				}
				const value: unknown = Reflect.get(dbHolder.current, prop, receiver);
				if (typeof value === 'function') {
					return (...args: unknown[]): unknown => Reflect.apply(value, dbHolder.current, args);
				}
				return value;
			}
		}
	);
	return { db: proxy, getDb: () => dbHolder.current };
});

vi.mock('$app/env/private', () => ({
	MCP_OAUTH_ISSUER: 'https://auth.example.test',
	MCP_RESOURCE_URL: 'https://studio.example.test/mcp'
}));

import {
	GET as listJobsHandler,
	POST as createJobHandler
} from '../../src/routes/api/v1/jobs/+server';
import {
	GET as getJobHandler,
	PATCH as patchJobHandler
} from '../../src/routes/api/v1/jobs/[id]/+server';
import { POST as markAppliedHandler } from '../../src/routes/api/v1/jobs/[id]/mark-applied/+server';
import {
	GET as listAppsHandler,
	POST as createAppHandler
} from '../../src/routes/api/v1/applications/+server';
import { GET as getAuditHandler } from '../../src/routes/api/v1/audit/+server';
import { sanitizeRelativeRedirect } from '../../src/lib/server/auth/oauth';
import { POST as mcpPostHandler } from '../../src/routes/mcp/+server';
import { GET as resourceMetadataHandler } from '../../src/routes/.well-known/oauth-protected-resource/mcp/+server';

let db: DbClient;
let ownerId: string;
let ownerEmail: string;
let ownerName: string;

function makeEvent(options: {
	url: string;
	method?: string;
	body?: unknown;
	headers?: Record<string, string>;
	params?: Record<string, string>;
	actor?: App.Locals['actor'];
}): RequestEvent {
	const headers = new Headers(options.headers);
	let rawBody: string | undefined;
	if (options.body !== undefined) {
		rawBody = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
		if (!headers.has('content-type')) {
			headers.set('content-type', 'application/json');
		}
	}
	const request = new Request(options.url, {
		method: options.method ?? 'GET',
		headers,
		body: rawBody
	});
	return {
		request,
		url: new URL(options.url),
		params: options.params ?? {},
		locals: {
			requestId: crypto.randomUUID(),
			actor: options.actor ?? null
		},
		cookies: {
			get: () => undefined,
			getAll: () => [],
			set: () => {},
			delete: () => {},
			serialize: () => ''
		},
		fetch,
		getClientAddress: () => '127.0.0.1',
		platform: undefined,
		route: { id: null },
		setHeaders: () => {},
		isDataRequest: false,
		isSubRequest: false,
		isRemoteRequest: false,
		tracing: { enabled: false, root: {} as never, current: {} as never }
	} as unknown as RequestEvent;
}

beforeEach(async () => {
	db = createDbClient({ url: ':memory:' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	dbHolder.current = db;

	const owner = await ensureOwnerUser(db, {
		email: 'api.owner@example.test',
		name: 'API Owner'
	});
	ownerId = owner.id;
	ownerEmail = owner.email;
	ownerName = owner.name;
});

describe('REST API auth, scopes, idempotency, concurrency, and isolation', () => {
	it('rejects unauthenticated requests with 401 and protects sensitive log fields', async () => {
		const res = await listJobsHandler(
			makeEvent({ url: 'https://studio.example.test/api/v1/jobs', actor: null }) as never
		);
		expect(res.status).toBe(401);
		const body = (await res.json()) as { code: string };
		expect(body.code).toBe('UNAUTHORIZED');

		const redacted = redactValue({
			authorization: 'Bearer secret-jwt',
			rawToken: 'cs_live_abcdef12345',
			bearerInText: 'cs_live_abcdef12345',
			passcode: 'hunter2',
			safeField: 'visible'
		}) as Record<string, unknown>;
		expect(redacted.authorization).toBe('[REDACTED]');
		expect(redacted.rawToken).toBe('[REDACTED]');
		expect(redacted.bearerInText).toBe('[REDACTED:19chars]');
		expect(redacted.passcode).toBe('[REDACTED]');
		expect(redacted.safeField).toBe('visible');
	});

	it('enforces scoped cs_live_ credentials, revocation, and expiry', async () => {
		const issued = await createApiCredential(db, {
			userId: ownerId,
			name: 'tris-readonly',
			scopes: ['overview:read', 'jobs:read'],
			expiresInDays: 7
		});
		expect(issued.rawToken.startsWith('cs_live_')).toBe(true);

		const stored = (
			await db.select().from(apiCredentials).where(eq(apiCredentials.id, issued.id)).limit(1)
		)[0];
		expect(stored.tokenHash).not.toBe(issued.rawToken);

		const actor = await resolveBearerCredentialActor(db, issued.rawToken);
		expect(actor).not.toBeNull();
		expect(actor?.actorType).toBe('tris');
		expect(actor?.scopes).toEqual(['overview:read', 'jobs:read']);

		const readRes = await listJobsHandler(
			makeEvent({ url: 'https://studio.example.test/api/v1/jobs', actor }) as never
		);
		expect(readRes.status).toBe(200);

		const writeRes = await createJobHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/jobs',
				method: 'POST',
				actor,
				body: {
					companyName: 'ScopeCheck Corp',
					title: 'TypeScript Engineer',
					country: 'DE'
				}
			}) as never
		);
		expect(writeRes.status).toBe(403);

		const auditRes = await getAuditHandler(
			makeEvent({ url: 'https://studio.example.test/api/v1/audit', actor }) as never
		);
		expect(auditRes.status).toBe(403);

		const revoked = await revokeApiCredential(db, ownerId, issued.id);
		expect(revoked).toBe(true);
		expect(await resolveBearerCredentialActor(db, issued.rawToken)).toBeNull();

		const expired = await createApiCredential(db, {
			userId: ownerId,
			name: 'expired-cred',
			scopes: ['jobs:read'],
			expiresInDays: -1
		});
		expect(await resolveBearerCredentialActor(db, expired.rawToken)).toBeNull();
	});

	it('handles Idempotency-Key replay, payload mismatch 409, optimistic concurrency, and tenant isolation', async () => {
		const ownerActor: NonNullable<App.Locals['actor']> = {
			userId: ownerId,
			email: ownerEmail,
			name: ownerName,
			actorType: 'owner',
			actorId: ownerId,
			scopes: ['jobs:read', 'jobs:write', 'applications:write']
		};

		const payload = {
			companyName: 'Northstar Demo',
			title: 'Staff Full Stack TypeScript Engineer',
			country: 'NL',
			city: 'Amsterdam',
			workMode: 'hybrid',
			officialUrl: 'https://careers.example.test/nl/staff-ts',
			visaCategory: 'explicit_role_sponsor',
			verificationTier: 'verified_official',
			technicalFitText: 'TypeScript, React, Node.js, PostgreSQL'
		};

		const firstRes = await createJobHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/jobs',
				method: 'POST',
				actor: ownerActor,
				headers: { 'idempotency-key': 'create-job-001' },
				body: payload
			}) as never
		);
		expect(firstRes.status).toBe(201);
		const firstBody = (await firstRes.json()) as { job: { id: string; version: number } };

		// Identical replay returns exact same response and does not duplicate
		const replayRes = await createJobHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/jobs',
				method: 'POST',
				actor: ownerActor,
				headers: { 'idempotency-key': 'create-job-001' },
				body: payload
			}) as never
		);
		expect(replayRes.status).toBe(201);
		const replayBody = (await replayRes.json()) as { job: { id: string } };
		expect(replayBody.job.id).toBe(firstBody.job.id);

		const allJobs = await db.select().from(jobs).where(eq(jobs.userId, ownerId));
		expect(allJobs).toHaveLength(1);

		// Different payload with reused Idempotency-Key returns 409 CONFLICT
		const mismatchRes = await createJobHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/jobs',
				method: 'POST',
				actor: ownerActor,
				headers: { 'idempotency-key': 'create-job-001' },
				body: { ...payload, title: 'Different Role Title' }
			}) as never
		);
		expect(mismatchRes.status).toBe(409);

		// Optimistic concurrency update succeeds with matching version, conflicts with stale version
		const patchOk = await patchJobHandler(
			makeEvent({
				url: `https://studio.example.test/api/v1/jobs/${firstBody.job.id}`,
				method: 'PATCH',
				params: { id: firstBody.job.id },
				actor: ownerActor,
				body: {
					manualNotes: 'Confirmed relocation stipend',
					expectedVersion: 1
				}
			}) as never
		);
		expect(patchOk.status).toBe(200);
		const updatedJob = (await patchOk.json()) as { job: { version: number } };
		expect(updatedJob.job.version).toBe(2);

		const patchStale = await patchJobHandler(
			makeEvent({
				url: `https://studio.example.test/api/v1/jobs/${firstBody.job.id}`,
				method: 'PATCH',
				params: { id: firstBody.job.id },
				actor: ownerActor,
				body: {
					manualNotes: 'Stale write',
					expectedVersion: 1
				}
			}) as never
		);
		expect(patchStale.status).toBe(409);

		// Reject mark-applied unless actuallySubmitted === true
		const unsafeApplyRes = await markAppliedHandler(
			makeEvent({
				url: `https://studio.example.test/api/v1/jobs/${firstBody.job.id}/mark-applied`,
				method: 'POST',
				params: { id: firstBody.job.id },
				actor: ownerActor,
				body: { actuallySubmitted: false }
			}) as never
		);
		expect(unsafeApplyRes.status).toBe(422);

		// Cross-owner isolation: another user cannot read owner's job
		const otherUserId = crypto.randomUUID();
		await db.insert(users).values({
			id: otherUserId,
			email: 'other@example.test',
			name: 'Other User',
			subject: 'other-subject-01'
		});
		const otherActor: NonNullable<App.Locals['actor']> = {
			userId: otherUserId,
			email: 'other@example.test',
			name: 'Other User',
			actorType: 'owner',
			actorId: otherUserId,
			scopes: ['jobs:read']
		};
		const crossRead = await getJobHandler(
			makeEvent({
				url: `https://studio.example.test/api/v1/jobs/${firstBody.job.id}`,
				params: { id: firstBody.job.id },
				actor: otherActor
			}) as never
		);
		expect(crossRead.status).toBe(404);
	});

	it('enforces DB-backed rate limits across requests', async () => {
		const r1 = await checkRateLimit(db, 'test:bucket', 2, 60);
		const r2 = await checkRateLimit(db, 'test:bucket', 2, 60);
		const r3 = await checkRateLimit(db, 'test:bucket', 2, 60);
		expect(r1.allowed).toBe(true);
		expect(r2.allowed).toBe(true);
		expect(r3.allowed).toBe(false);
	});

	it('supports POST /api/v1/applications with safety confirmation and calendar GET view', async () => {
		const actor: NonNullable<App.Locals['actor']> = {
			userId: ownerId,
			email: ownerEmail,
			name: ownerName,
			actorType: 'tris',
			actorId: 'cred:tris-apps',
			scopes: ['applications:read', 'applications:write']
		};

		// Rejects submitted status without actuallySubmitted=true
		const unsafePost = await createAppHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/applications',
				method: 'POST',
				actor,
				body: {
					companyName: 'Safety Check Co',
					roleTitle: 'Backend Engineer',
					status: 'applied'
				}
			}) as never
		);
		expect(unsafePost.status).toBe(422);

		// Allows saved status without actuallySubmitted
		const savedPost = await createAppHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/applications',
				method: 'POST',
				actor,
				headers: { 'idempotency-key': 'app-create-001' },
				body: {
					companyName: 'Safety Check Co',
					roleTitle: 'Backend Engineer',
					status: 'saved'
				}
			}) as never
		);
		expect(savedPost.status).toBe(201);

		const calRes = await listAppsHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/applications?view=calendar',
				actor
			}) as never
		);
		expect(calRes.status).toBe(200);
		const calBody = (await calRes.json()) as { interviews: unknown[]; tasks: unknown[] };
		expect(Array.isArray(calBody.interviews)).toBe(true);
		expect(Array.isArray(calBody.tasks)).toBe(true);
	});

	it('sanitizes relative redirect targets against open redirects', () => {
		expect(sanitizeRelativeRedirect('/opportunities?stage=ready')).toBe(
			'/opportunities?stage=ready'
		);
		expect(sanitizeRelativeRedirect('//evil.example.com')).toBe('/today');
		expect(sanitizeRelativeRedirect('/\\evil.example.com')).toBe('/today');
		expect(sanitizeRelativeRedirect('https://evil.example.com')).toBe('/today');
		expect(sanitizeRelativeRedirect('/login?next=/today')).toBe('/today');
	});
});

describe('RFC 9728 metadata, RS256 OAuth 2.1 verification, and Remote MCP transport', () => {
	it('returns 401 with RFC 9728 WWW-Authenticate for unauthenticated or cookie-session MCP requests', async () => {
		const metaRes = await resourceMetadataHandler(
			makeEvent({
				url: 'https://studio.example.test/.well-known/oauth-protected-resource/mcp'
			}) as never
		);
		expect(metaRes.status).toBe(200);
		const meta = (await metaRes.json()) as {
			resource: string;
			authorization_servers: string[];
			scopes_supported: string[];
		};
		expect(meta.resource).toBe('https://studio.example.test/mcp');
		expect(meta.authorization_servers).toEqual(['https://auth.example.test']);
		expect(meta.scopes_supported).toContain('overview:read');

		const unauthMcp = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				actor: null,
				body: { jsonrpc: '2.0', id: 1, method: 'initialize' }
			}) as never
		);
		expect(unauthMcp.status).toBe(401);
		expect(unauthMcp.headers.get('www-authenticate')).toContain(
			'resource_metadata="https://studio.example.test/.well-known/oauth-protected-resource/mcp"'
		);

		// Browser owner cookie sessions must NOT bypass OAuth 2.1 Bearer requirement on /mcp
		const ownerSessionAttempt = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				actor: {
					userId: ownerId,
					email: ownerEmail,
					name: ownerName,
					actorType: 'owner',
					actorId: ownerId,
					scopes: ['overview:read']
				},
				body: { jsonrpc: '2.0', id: 1, method: 'initialize' }
			}) as never
		);
		expect(ownerSessionAttempt.status).toBe(401);
	});

	it('verifies RS256 OAuth JWT, rejects bad issuer/audience/subject/expiry, and executes scoped MCP tools', async () => {
		const { publicKey, privateKey } = await generateKeyPair('RS256');
		const publicJwk = await exportJWK(publicKey);
		publicJwk.kid = 'test-key-1';
		publicJwk.use = 'sig';
		publicJwk.alg = 'RS256';
		const jwksJson = JSON.stringify({ keys: [publicJwk] });

		const resourceUrl = 'https://studio.example.test/mcp';
		const issuer = 'https://auth.example.test';

		const validJwt = await new SignJWT({
			email: ownerEmail,
			scope: 'overview:read jobs:read jobs:write applications:write tasks:write'
		})
			.setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.setExpirationTime('10m')
			.sign(privateKey);

		const mcpActor = await verifyMcpOAuthToken(db, validJwt, {
			issuer,
			resourceUrl,
			allowedSubject: 'connector-tris-01',
			allowedEmail: ownerEmail,
			testJwksJson: jwksJson
		});
		expect(mcpActor).not.toBeNull();
		expect(mcpActor?.actorType).toBe('tris');
		expect(mcpActor?.actorId).toBe('mcp:connector-tris-01');
		expect(mcpActor?.scopes).toContain('jobs:write');
		expect(mcpActor?.scopes).not.toContain('audit:read');

		// Reject mismatched audience
		const badAudJwt = await new SignJWT({ email: ownerEmail, scope: 'overview:read' })
			.setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
			.setIssuer(issuer)
			.setAudience('https://wrong-audience.example.test/mcp')
			.setSubject('connector-tris-01')
			.setExpirationTime('10m')
			.sign(privateKey);
		await expect(
			verifyMcpOAuthToken(db, badAudJwt, {
				issuer,
				resourceUrl,
				allowedSubject: 'connector-tris-01',
				testJwksJson: jwksJson
			})
		).rejects.toThrow();

		// Reject expired token
		const expiredJwt = await new SignJWT({ email: ownerEmail, scope: 'overview:read' })
			.setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.setExpirationTime('-5s')
			.sign(privateKey);
		await expect(
			verifyMcpOAuthToken(db, expiredJwt, {
				issuer,
				resourceUrl,
				allowedSubject: 'connector-tris-01',
				testJwksJson: jwksJson
			})
		).rejects.toThrow();

		// Reject disallowed subject even with valid signature
		const wrongSubActor = await verifyMcpOAuthToken(db, validJwt, {
			issuer,
			resourceUrl,
			allowedSubject: 'some-other-subject',
			testJwksJson: jwksJson
		});
		expect(wrongSubActor).toBeNull();

		// Reject unverified email claim when allowedEmail is enforced
		const unverifiedEmailJwt = await new SignJWT({
			email: ownerEmail,
			email_verified: false,
			scope: 'overview:read'
		})
			.setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.setExpirationTime('10m')
			.sign(privateKey);
		const unverifiedActor = await verifyMcpOAuthToken(db, unverifiedEmailJwt, {
			issuer,
			resourceUrl,
			allowedEmail: ownerEmail,
			testJwksJson: jwksJson
		});
		expect(unverifiedActor).toBeNull();

		// Call live /mcp endpoint: initialize + tools/list + preview_job_upserts + scope error check
		const mcpHeaders = {
			accept: 'application/json, text/event-stream',
			'content-type': 'application/json'
		};

		const listToolsRes = await mcpPostHandler(
			makeEvent({
				url: resourceUrl,
				method: 'POST',
				headers: mcpHeaders,
				actor: mcpActor,
				body: { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
			}) as never
		);
		expect(listToolsRes.status).toBe(200);
		const toolsPayload = (await listToolsRes.json()) as {
			result?: { tools: Array<{ name: string }> };
		};
		const toolNames = (toolsPayload.result?.tools ?? []).map((t) => t.name);
		expect(toolNames).toContain('get_career_overview');
		expect(toolNames).toContain('preview_job_upserts');
		expect(toolNames).toContain('commit_job_upserts');
		expect(toolNames).toContain('mark_application_submitted');
		expect(toolNames).not.toContain('auto_apply');
		expect(toolNames).not.toContain('send_email');

		// Execute preview_job_upserts -> commit_job_upserts over MCP HTTP transport
		const previewCall = await mcpPostHandler(
			makeEvent({
				url: resourceUrl,
				method: 'POST',
				headers: mcpHeaders,
				actor: mcpActor,
				body: {
					jsonrpc: '2.0',
					id: 2,
					method: 'tools/call',
					params: {
						name: 'preview_job_upserts',
						arguments: {
							items: [
								{
									company: 'Kestrel Robotics Demo',
									role: 'Full Stack Engineer',
									country: 'NL',
									sourceUrl: 'https://careers.example.test/kestrel/fs',
									verification: { state: 'verified_official' },
									visa: { status: 'explicit_role_sponsor', evidence: 'Confirmed HSM sponsor' },
									whyItFits: 'TypeScript, React, Node.js'
								}
							]
						}
					}
				}
			}) as never
		);
		expect(previewCall.status).toBe(200);
		const previewRpc = (await previewCall.json()) as {
			result?: { isError?: boolean; content: Array<{ text: string }> };
		};
		expect(previewRpc.result?.isError).not.toBe(true);
		const previewData = JSON.parse(previewRpc.result!.content[0].text) as {
			previewId: string;
			checksum: string;
		};

		const commitCall = await mcpPostHandler(
			makeEvent({
				url: resourceUrl,
				method: 'POST',
				headers: mcpHeaders,
				actor: mcpActor,
				body: {
					jsonrpc: '2.0',
					id: 3,
					method: 'tools/call',
					params: {
						name: 'commit_job_upserts',
						arguments: {
							previewId: previewData.previewId,
							checksum: previewData.checksum
						}
					}
				}
			}) as never
		);
		expect(commitCall.status).toBe(200);
		const commitRpc = (await commitCall.json()) as {
			result?: { isError?: boolean; content: Array<{ text: string }> };
		};
		expect(commitRpc.result?.isError).not.toBe(true);
		const commitData = JSON.parse(commitRpc.result!.content[0].text) as {
			alreadyCommitted: boolean;
			outcomes: Array<{ operation: string; jobId: string | null }>;
		};
		expect(commitData.alreadyCommitted).toBe(false);
		expect(commitData.outcomes[0]?.operation).toBe('created');
		expect(commitData.outcomes[0]?.jobId).toBeTruthy();

		// Calling audit tool without audit:read scope must fail with scope error
		const forbiddenToolCall = await mcpPostHandler(
			makeEvent({
				url: resourceUrl,
				method: 'POST',
				headers: mcpHeaders,
				actor: mcpActor,
				body: {
					jsonrpc: '2.0',
					id: 4,
					method: 'tools/call',
					params: {
						name: 'get_recent_audit',
						arguments: { limit: 10 }
					}
				}
			}) as never
		);
		expect(forbiddenToolCall.status).toBe(200);
		const forbiddenRpc = (await forbiddenToolCall.json()) as {
			result?: { isError?: boolean; content: Array<{ text: string }> };
		};
		expect(forbiddenRpc.result?.isError).toBe(true);
		expect(forbiddenRpc.result?.content[0]?.text).toContain('audit:read');
	});
});
