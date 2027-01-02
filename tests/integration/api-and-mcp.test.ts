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
import { apiCredentials, dailyPlans, jobs, tasks, users } from '../../src/lib/server/db/schema';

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
import { GET as getOverviewHandler } from '../../src/routes/api/v1/overview/+server';
import { GET as getDailyPlansHandler } from '../../src/routes/api/v1/daily-plans/+server';
import { OAUTH_TX_COOKIE_NAME, sanitizeRelativeRedirect } from '../../src/lib/server/auth/oauth';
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
			email_verified: true,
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

	it('read-only overview, daily-plans GET, and MCP get_career_overview create zero tasks or plans, and rejects weak JWTs', async () => {
		expect(OAUTH_TX_COOKIE_NAME).toBe('cs_oauth_tx');

		const issued = await createApiCredential(db, {
			userId: ownerId,
			name: 'ReadOnlyAgent',
			scopes: ['overview:read', 'tasks:read']
		});
		const readActor = await resolveBearerCredentialActor(db, issued.rawToken);
		expect(readActor).not.toBeNull();

		const overviewRes = await getOverviewHandler(
			makeEvent({ url: 'https://studio.example.test/api/v1/overview', actor: readActor }) as never
		);
		expect(overviewRes.status).toBe(200);
		const overviewJson = (await overviewRes.json()) as {
			dailyPlan: unknown;
			todayTasks: unknown[];
		};
		expect(overviewJson.dailyPlan).toBeNull();

		const dailyPlansRes = await getDailyPlansHandler(
			makeEvent({
				url: 'https://studio.example.test/api/v1/daily-plans',
				actor: readActor
			}) as never
		);
		expect(dailyPlansRes.status).toBe(200);
		const dailyPlansJson = (await dailyPlansRes.json()) as { plan: unknown; tasks: unknown[] };
		expect(dailyPlansJson.plan).toBeNull();

		const mcpRes = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				headers: {
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json'
				},
				actor: {
					userId: ownerId,
					email: ownerEmail,
					name: ownerName,
					actorType: 'tris',
					actorId: 'mcp:readonly',
					scopes: ['overview:read']
				},
				body: {
					jsonrpc: '2.0',
					id: 1,
					method: 'tools/call',
					params: { name: 'get_career_overview', arguments: {} }
				}
			}) as never
		);
		expect(mcpRes.status).toBe(200);

		expect(await db.select().from(tasks)).toHaveLength(0);
		expect(await db.select().from(dailyPlans)).toHaveLength(0);

		// Reject OAuth JWT lacking exp claim, omitted email_verified, and disallowed HS256 alg
		const { publicKey, privateKey } = await generateKeyPair('RS256');
		const publicJwk = await exportJWK(publicKey);
		publicJwk.kid = 'k-neg';
		publicJwk.use = 'sig';
		publicJwk.alg = 'RS256';
		const jwksJson = JSON.stringify({ keys: [publicJwk] });
		const issuer = 'https://auth.example.test';
		const resourceUrl = 'https://studio.example.test/mcp';

		const noExpJwt = await new SignJWT({
			email: ownerEmail,
			email_verified: true,
			scope: 'overview:read'
		})
			.setProtectedHeader({ alg: 'RS256', kid: 'k-neg' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.sign(privateKey);
		await expect(
			verifyMcpOAuthToken(db, noExpJwt, {
				issuer,
				resourceUrl,
				allowedSubject: 'connector-tris-01',
				allowedEmail: ownerEmail,
				testJwksJson: jwksJson
			})
		).rejects.toThrow();

		const omittedVerifiedJwt = await new SignJWT({ email: ownerEmail, scope: 'overview:read' })
			.setProtectedHeader({ alg: 'RS256', kid: 'k-neg' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.setExpirationTime('10m')
			.sign(privateKey);
		const verifiedMissingActor = await verifyMcpOAuthToken(db, omittedVerifiedJwt, {
			issuer,
			resourceUrl,
			allowedEmail: ownerEmail,
			testJwksJson: jwksJson
		});
		expect(verifiedMissingActor).toBeNull();

		const hsJwt = await new SignJWT({
			email: ownerEmail,
			email_verified: true,
			scope: 'overview:read'
		})
			.setProtectedHeader({ alg: 'HS256' })
			.setIssuer(issuer)
			.setAudience(resourceUrl)
			.setSubject('connector-tris-01')
			.setExpirationTime('10m')
			.sign(new TextEncoder().encode('weak-symmetric-secret-0123456789abcdef'));
		await expect(
			verifyMcpOAuthToken(db, hsJwt, {
				issuer,
				resourceUrl,
				allowedSubject: 'connector-tris-01',
				testJwksJson: jwksJson
			})
		).rejects.toThrow();
	});

	it('enforces prep:read and prep:write scopes, cursor pagination, tenant isolation, and owner-only completion across REST and MCP', async () => {
		const { GET: getPrepToday } = await import('../../src/routes/api/v1/preparation/today/+server');
		const { GET: listPrepItems } =
			await import('../../src/routes/api/v1/preparation/items/+server');
		const { GET: getPrepItem } =
			await import('../../src/routes/api/v1/preparation/items/[id]/+server');
		const { POST: postPrepAttempt } =
			await import('../../src/routes/api/v1/preparation/items/[id]/attempts/+server');
		const { POST: postPrepArchive } =
			await import('../../src/routes/api/v1/preparation/items/[id]/archive/+server');
		const { POST: postPrepPreview } =
			await import('../../src/routes/api/v1/preparation/import/preview/+server');
		const { buildProtectedResourceMetadata } =
			await import('../../src/lib/server/integrations/mcp-server');

		const meta = buildProtectedResourceMetadata('https://studio.example.test');
		expect(meta.scopes_supported).toContain('prep:read');
		expect(meta.scopes_supported).toContain('prep:write');

		const readOnlyActor = {
			userId: ownerId,
			email: ownerEmail,
			name: ownerName,
			actorType: 'tris' as const,
			actorId: 'mcp:prep-read',
			scopes: ['prep:read']
		};

		// 1. Read-only endpoints create zero daily_plans or tasks
		const todayBefore = await getPrepToday(
			makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/today',
				actor: readOnlyActor
			}) as never
		);
		expect(todayBefore.status).toBe(200);
		expect(await db.select().from(dailyPlans)).toHaveLength(0);
		expect(await db.select().from(tasks)).toHaveLength(0);

		// 2. Missing prep:write rejects bank preview via REST and MCP
		const deniedPreview = await postPrepPreview(
			makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/import/preview',
				method: 'POST',
				actor: readOnlyActor,
				body: { sourceName: 'denied.json', bank: { schemaVersion: 1, days: [] } }
			}) as never
		);
		expect(deniedPreview.status).toBe(403);

		// 3. Full prep:read + prep:write Tris MCP flow imports fictional bank and assigns slots (without completion tool)
		const writeActor = {
			userId: ownerId,
			email: ownerEmail,
			name: ownerName,
			actorType: 'tris' as const,
			actorId: 'mcp:prep-writer',
			scopes: ['prep:read', 'prep:write']
		};

		const toolsListRes = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				headers: {
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json'
				},
				actor: writeActor,
				body: { jsonrpc: '2.0', id: 10, method: 'tools/list', params: {} }
			}) as never
		);
		expect(toolsListRes.status).toBe(200);
		const toolsJson = (await toolsListRes.json()) as {
			result?: { tools: Array<{ name: string }> };
		};
		const toolNames = toolsJson.result?.tools.map((t) => t.name) ?? [];
		expect(toolNames).toContain('get_preparation_today');
		expect(toolNames).toContain('list_preparation_items');
		expect(toolNames).toContain('get_preparation_item');
		expect(toolNames).toContain('get_practice_summary');
		expect(toolNames).toContain('preview_preparation_import');
		expect(toolNames).toContain('commit_preparation_import');
		expect(toolNames).toContain('upsert_preparation_assignments');
		expect(toolNames).not.toContain('record_prep_attempt');

		const previewRpc = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				headers: {
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json'
				},
				actor: writeActor,
				body: {
					jsonrpc: '2.0',
					id: 11,
					method: 'tools/call',
					params: {
						name: 'preview_preparation_import',
						arguments: {
							sourceName: 'mcp-fictional-bank.json',
							bank: {
								schemaVersion: 1,
								days: [
									{
										day: 1,
										theme: 'Resilient APIs',
										interview: [
											{
												id: 'HR-MCP-01',
												category: 'behavioral',
												question: 'Describe an ambiguous incident response.',
												suggestedAnswer: 'Coordinated rollback and clear postmortem actions.'
											},
											{
												id: 'TECH-MCP-01',
												category: 'technical',
												question: 'Explain token bucket vs leaky bucket rate limits.',
												suggestedAnswer: 'Token bucket allows bursts; leaky bucket smooths outflow.'
											}
										],
										english: {
											id: 'EN-MCP-01',
											minutes: 8,
											task: 'Explain trade-offs cleanly in 90 seconds.',
											completion: 'Maintain calm pacing without filler words.'
										},
										coding: {
											id: 'CODE-MCP-01',
											minutes: 15,
											language: 'TypeScript',
											prompt: 'Merge overlapping intervals.',
											examples: '[[1,3],[2,6]] -> [[1,6]]',
											rule: 'Sort intervals by start time first.'
										}
									}
								]
							}
						}
					}
				}
			}) as never
		);
		expect(previewRpc.status).toBe(200);
		const previewPayload = JSON.parse(
			((await previewRpc.json()) as { result: { content: Array<{ text: string }> } }).result
				.content[0].text
		) as { previewId: string; checksum: string; totalItems: number };
		expect(previewPayload.totalItems).toBe(4);

		const commitRpc = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				headers: {
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json'
				},
				actor: writeActor,
				body: {
					jsonrpc: '2.0',
					id: 12,
					method: 'tools/call',
					params: {
						name: 'commit_preparation_import',
						arguments: {
							previewId: previewPayload.previewId,
							checksum: previewPayload.checksum,
							backupConfirmed: true,
							operationId: 'mcp-prep-commit-1'
						}
					}
				}
			}) as never
		);
		expect(commitRpc.status).toBe(200);

		const assignRpc = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				headers: {
					accept: 'application/json, text/event-stream',
					'content-type': 'application/json'
				},
				actor: writeActor,
				body: {
					jsonrpc: '2.0',
					id: 13,
					method: 'tools/call',
					params: {
						name: 'upsert_preparation_assignments',
						arguments: {
							date: '2027-02-01',
							stableIds: ['HR-MCP-01', 'TECH-MCP-01', 'EN-MCP-01', 'CODE-MCP-01'],
							operationId: 'mcp-assign-1'
						}
					}
				}
			}) as never
		);
		expect(assignRpc.status).toBe(200);
		const assignedToday = JSON.parse(
			((await assignRpc.json()) as { result: { content: Array<{ text: string }> } }).result
				.content[0].text
		) as { assignments: Array<{ item: { stableId: string } }> };
		expect(assignedToday.assignments).toHaveLength(4);

		// 4. Cursor pagination returns non-overlapping pages
		const page1Res = await listPrepItems(
			makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items?limit=2',
				actor: readOnlyActor
			}) as never
		);
		const page1 = (await page1Res.json()) as {
			items: Array<{ stableId: string }>;
			nextCursor: string | null;
			total: number;
		};
		expect(page1.total).toBe(4);
		expect(page1.items).toHaveLength(2);
		expect(page1.nextCursor).not.toBeNull();

		const page2Res = await listPrepItems(
			makeEvent({
				url: `https://studio.example.test/api/v1/preparation/items?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
				actor: readOnlyActor
			}) as never
		);
		const page2 = (await page2Res.json()) as {
			items: Array<{ stableId: string }>;
			nextCursor: string | null;
		};
		expect(page2.items).toHaveLength(2);
		const combinedIds = new Set([
			...page1.items.map((i) => i.stableId),
			...page2.items.map((i) => i.stableId)
		]);
		expect(combinedIds.size).toBe(4);

		// 5. Cross-owner isolation fails with 404 (on both reads and writes)
		const otherUserId = crypto.randomUUID();
		await db.insert(users).values({
			id: otherUserId,
			email: 'other.prep@example.test',
			name: 'Other Prep User',
			subject: 'other-prep-sub-01'
		});
		const otherActor: NonNullable<App.Locals['actor']> = {
			userId: otherUserId,
			email: 'other.prep@example.test',
			name: 'Other Prep User',
			actorType: 'owner',
			actorId: otherUserId,
			scopes: ['prep:read', 'prep:write']
		};
		const crossRes = await getPrepItem({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01',
				actor: otherActor
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(crossRes.status).toBe(404);

		const crossArchiveRes = await postPrepArchive({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01/archive',
				method: 'POST',
				actor: otherActor,
				body: { archived: true }
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(crossArchiveRes.status).toBe(404);

		// 6. Tris REST token with prep:write cannot record/complete owner practice attempt (403); owner succeeds (201)
		const trisAttemptRes = await postPrepAttempt({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01/attempts',
				method: 'POST',
				actor: writeActor,
				body: {
					responseText: 'Tris trying REST complete',
					confidence: 5,
					resultStatus: 'completed',
					markTaskDone: true
				}
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(trisAttemptRes.status).toBe(403);

		const ownerAttemptRes = await postPrepAttempt({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01/attempts',
				method: 'POST',
				actor: {
					userId: ownerId,
					email: ownerEmail,
					name: ownerName,
					actorType: 'owner',
					actorId: ownerId,
					scopes: ['prep:read', 'prep:write']
				},
				body: {
					responseText: 'Owner self-attempt completed cleanly.',
					revealedAnswer: true,
					confidence: 4,
					resultStatus: 'completed',
					markTaskDone: false
				}
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(ownerAttemptRes.status).toBe(201);

		const staleArchiveRes = await postPrepArchive({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01/archive',
				method: 'POST',
				actor: writeActor,
				body: { archived: true, expectedVersion: 1 }
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(staleArchiveRes.status).toBe(409);

		const archiveRes = await postPrepArchive({
			...makeEvent({
				url: 'https://studio.example.test/api/v1/preparation/items/HR-MCP-01/archive',
				method: 'POST',
				actor: writeActor,
				body: { archived: true, expectedVersion: 2 }
			}),
			params: { id: 'HR-MCP-01' }
		} as never);
		expect(archiveRes.status).toBe(200);
	});
});

describe('security, wildcard escaping, body caps, and quota cleanup', () => {
	it('rejects oversized MCP POST payloads (>512 KiB) with HTTP 413', async () => {
		const secActor = {
			userId: ownerId,
			email: 'owner@example.com',
			name: 'Owner',
			actorType: 'tris' as const,
			actorId: 'cred-sec-mcp',
			scopes: ['mcp:use', 'overview:read']
		};

		const res = await mcpPostHandler(
			makeEvent({
				url: 'https://studio.example.test/mcp',
				method: 'POST',
				actor: secActor,
				headers: { 'content-type': 'application/json' },
				body: {
					jsonrpc: '2.0',
					id: 999,
					method: 'tools/list',
					params: { pad: 'a'.repeat(550 * 1024) }
				}
			}) as never
		);

		expect(res.status).toBe(413);
	});

	it('escapes SQL LIKE wildcards (% and _) in workspace search queries', async () => {
		const { GET: searchGet } = await import('../../src/routes/api/v1/search/+server');
		const secActor = {
			userId: ownerId,
			email: 'owner@example.com',
			name: 'Owner',
			actorType: 'tris' as const,
			actorId: 'cred-sec-search',
			scopes: ['overview:read']
		};

		for (const q of ['%', '_']) {
			const res = await searchGet(
				makeEvent({
					url: `https://studio.example.test/api/v1/search?q=${encodeURIComponent(q)}`,
					actor: secActor
				}) as never
			);
			expect(res.status).toBe(200);
			const payload = (await res.json()) as Record<string, unknown>;
			for (const val of Object.values(payload)) {
				if (Array.isArray(val)) {
					expect(val).toHaveLength(0);
				}
			}
		}
	});

	it('ignores expired idempotency records and prunes expired transient rows', async () => {
		const { eq } = await import('drizzle-orm');
		const { findIdempotencyRecord } = await import('../../src/lib/server/audit/audit');
		const { pruneExpiredEphemeralData } = await import('../../src/lib/server/audit/rate-limit');
		const { idempotencyKeys, oauthStates, rateLimitBuckets } =
			await import('../../src/lib/server/db/schema');

		const pastIso = new Date(Date.now() - 120_000).toISOString();
		const futureIso = new Date(Date.now() + 600_000).toISOString();
		const nowSec = Math.floor(Date.now() / 1000);

		await db.insert(idempotencyKeys).values([
			{
				userId: ownerId,
				routeKey: '/api/v1/test',
				idempotencyKey: 'expired-idem-key-test',
				requestHash: 'hash-old',
				responseStatus: 200,
				responseBodyJson: '{"ok":true}',
				expiresAt: pastIso
			},
			{
				userId: ownerId,
				routeKey: '/api/v1/test',
				idempotencyKey: 'active-idem-key-test',
				requestHash: 'hash-new',
				responseStatus: 200,
				responseBodyJson: '{"ok":true}',
				expiresAt: futureIso
			}
		]);

		await db.insert(oauthStates).values({
			state: 'expired-oauth-state-test',
			codeVerifier: 'verifier-test',
			nonce: 'nonce-test',
			provider: 'oidc',
			redirectTo: '/today',
			expiresAt: pastIso
		});

		await db.insert(rateLimitBuckets).values([
			{
				key: 'expired-rl-bucket-test',
				count: 1,
				resetAt: nowSec - 7200
			},
			{
				key: 'active-rl-bucket-test',
				count: 1,
				resetAt: nowSec + 600
			}
		]);

		expect(
			await findIdempotencyRecord(db, ownerId, '/api/v1/test', 'expired-idem-key-test')
		).toBeNull();
		expect(
			await findIdempotencyRecord(db, ownerId, '/api/v1/test', 'active-idem-key-test')
		).not.toBeNull();

		await pruneExpiredEphemeralData(db);

		expect(
			await db
				.select()
				.from(idempotencyKeys)
				.where(eq(idempotencyKeys.idempotencyKey, 'expired-idem-key-test'))
		).toHaveLength(0);
		expect(
			await db
				.select()
				.from(idempotencyKeys)
				.where(eq(idempotencyKeys.idempotencyKey, 'active-idem-key-test'))
		).toHaveLength(1);
		expect(
			await db.select().from(oauthStates).where(eq(oauthStates.state, 'expired-oauth-state-test'))
		).toHaveLength(0);
		expect(
			await db
				.select()
				.from(rateLimitBuckets)
				.where(eq(rateLimitBuckets.key, 'expired-rl-bucket-test'))
		).toHaveLength(0);
		expect(
			await db
				.select()
				.from(rateLimitBuckets)
				.where(eq(rateLimitBuckets.key, 'active-rl-bucket-test'))
		).toHaveLength(1);
	});

	it('restricts GET /api/v1/export strictly to owner sessions and blocks bearer tokens with 403', async () => {
		const { GET: exportGet } = await import('../../src/routes/api/v1/export/+server');
		const bearerActor = {
			userId: ownerId,
			email: ownerEmail,
			name: ownerName,
			actorType: 'tris' as const,
			actorId: 'cred-sec-export',
			scopes: ['overview:read']
		};

		const blocked = await exportGet(
			makeEvent({
				url: 'https://studio.example.test/api/v1/export?format=json',
				actor: bearerActor
			}) as never
		);
		expect(blocked.status).toBe(403);

		const ownerAllowed = await exportGet(
			makeEvent({
				url: 'https://studio.example.test/api/v1/export?format=json',
				actor: {
					userId: ownerId,
					email: ownerEmail,
					name: ownerName,
					actorType: 'owner',
					actorId: ownerId,
					scopes: ['overview:read']
				}
			}) as never
		);
		expect(ownerAllowed.status).toBe(200);
	});

	it('aborts chunked streaming JSON bodies >512 KiB without Content-Length with HTTP 413', async () => {
		const { readJsonBody, apiErrorResponse } = await import('../../src/lib/server/api/http');

		const chunk = new TextEncoder().encode('x'.repeat(200 * 1024));
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('{"pad":"'));
				controller.enqueue(chunk);
				controller.enqueue(chunk);
				controller.enqueue(chunk);
				controller.enqueue(new TextEncoder().encode('"}'));
				controller.close();
			}
		});

		const req = new Request('https://studio.example.test/api/v1/jobs', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: stream,
			duplex: 'half'
		} as RequestInit & { duplex: 'half' });

		let caught: unknown = null;
		try {
			await readJsonBody({
				request: req,
				locals: { requestId: 'req-stream-cap', actor: null }
			} as never);
		} catch (err) {
			caught = err;
		}
		expect(caught).not.toBeNull();
		const res = apiErrorResponse(caught, 'req-stream-cap');
		expect(res.status).toBe(413);
	});

	it('keeps getTodayOverview read-only (zero writes) and within bounded SQL query count', async () => {
		const { getTodayOverview } = await import('../../src/lib/server/domain/overview');
		const rawClient = (db as unknown as { $client: { execute: (...args: unknown[]) => unknown } })
			.$client;
		const originalExecute = rawClient.execute.bind(rawClient);

		const queries: string[] = [];
		rawClient.execute = (...args: unknown[]) => {
			const first = args[0] as string | { sql?: string };
			const sqlText = typeof first === 'string' ? first : (first?.sql ?? '');
			queries.push(sqlText.trim());
			return originalExecute(...args);
		};

		try {
			const overview = await getTodayOverview(db, ownerId);
			expect(overview.todayDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		} finally {
			rawClient.execute = originalExecute;
		}

		const writeQueries = queries.filter((q) =>
			/^(insert|update|delete|replace|create|alter|drop)\b/i.test(q)
		);
		expect(writeQueries).toEqual([]);
		expect(queries.length).toBeLessThanOrEqual(20);
	});
});
