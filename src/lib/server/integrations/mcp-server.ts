import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listAuditEntries } from '../audit/audit';
import { hasRequiredScope } from '../auth/credentials';
import type { DbClient } from '../db/client';
import { API_SCOPES, type ApiScope } from '../db/schema';
import {
	addApplicationEvent,
	getApplicationDetail,
	listApplications,
	markJobAsApplied
} from '../domain/applications';
import { listContacts, upsertContact } from '../domain/contacts';
import { finishSyncRun, startSyncRun, upsertEmailEventsBatch } from '../domain/insights';
import {
	archiveJob,
	commitJobUpsertBatch,
	getJobDetail,
	listJobs,
	previewJobUpsertBatch
} from '../domain/jobs';
import { getTodayOverview } from '../domain/overview';
import {
	commitPreparationImport,
	getPracticeSummary,
	getPreparationItemDetail,
	getPreparationToday,
	listPreparationItems,
	previewPreparationImport,
	upsertPreparationAssignments
} from '../domain/preparation';
import { createTask, listTasks, updateTask, upsertDailyPlan } from '../domain/tasks';
import {
	applicationEventCreateSchema,
	archiveJobSchema,
	contactUpsertSchema,
	dailyPlanUpsertSchema,
	emailEventUpsertBatchSchema,
	jobUpsertCommitSchema,
	jobUpsertPreviewSchema,
	markAppliedSchema,
	prepAssignmentUpsertSchema,
	prepImportCommitSchema,
	prepImportPreviewSchema,
	prepSummaryQuerySchema,
	taskCreateSchema
} from '#lib/validation';

function okResult(payload: unknown) {
	return {
		content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }]
	};
}

function errResult(message: string) {
	return {
		isError: true,
		content: [{ type: 'text' as const, text: message }]
	};
}

function assertScope(actor: NonNullable<App.Locals['actor']>, scope: ApiScope) {
	if (!hasRequiredScope(actor, scope)) {
		throw new Error(`Forbidden: missing required OAuth scope "${scope}".`);
	}
}

export function createProoflineMcpServer(
	db: DbClient,
	actor: NonNullable<App.Locals['actor']>,
	requestId: string
): McpServer {
	const server = new McpServer({
		name: 'proofline',
		version: '1.0.0'
	});

	const actorCtx = {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		requestId
	};

	const wrap = <T>(
		scope: ApiScope,
		handler: (input: T) => Promise<unknown>
	): ((args: T) => Promise<ReturnType<typeof okResult> | ReturnType<typeof errResult>>) => {
		return async (args: T) => {
			try {
				assertScope(actor, scope);
				const data = await handler(args);
				return okResult(data);
			} catch (err) {
				return errResult(err instanceof Error ? err.message : 'Tool execution error.');
			}
		};
	};

	server.registerTool(
		'get_career_overview',
		{
			description:
				'Read computed Today overview metrics, active daily plan, follow-ups due, upcoming interviews, and top 5 verified opportunities.',
			inputSchema: z.object({}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('overview:read', async () => getTodayOverview(db, actor.userId))
	);

	server.registerTool(
		'list_opportunities',
		{
			description: 'List filtered and paginated job opportunities.',
			inputSchema: z.object({
				stage: z.enum(['all', 'ready', 'verify_first', 'saved', 'applied', 'archived']).optional(),
				q: z.string().max(120).optional(),
				country: z.string().max(16).optional(),
				visa: z
					.enum([
						'all',
						'explicit_role_sponsor',
						'employer_possible',
						'relocation_only',
						'unknown',
						'not_offered',
						'not_needed'
					])
					.optional(),
				page: z.number().int().min(1).optional(),
				limit: z.number().int().min(1).max(50).optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('jobs:read', async (input) =>
			listJobs(db, actor.userId, {
				stage: input.stage ?? 'all',
				q: input.q,
				country: input.country,
				visa: input.visa ?? 'all',
				page: input.page ?? 1,
				limit: input.limit ?? 20
			})
		)
	);

	server.registerTool(
		'get_opportunity',
		{
			description:
				'Read full opportunity details, score breakdown, visa evidence, sources, and contacts.',
			inputSchema: z.object({ jobId: z.string().uuid() }),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('jobs:read', async ({ jobId }) => {
			const detail = await getJobDetail(db, actor.userId, jobId);
			if (!detail) throw new Error('Opportunity not found.');
			return detail;
		})
	);

	server.registerTool(
		'list_applications',
		{
			description: 'List tracked applications filtered by pipeline stage and search query.',
			inputSchema: z.object({
				status: z
					.enum([
						'all',
						'active',
						'saved',
						'applied',
						'screening',
						'assessment',
						'interview',
						'offer',
						'accepted',
						'rejected',
						'withdrawn',
						'closed'
					])
					.optional(),
				q: z.string().max(120).optional(),
				page: z.number().int().min(1).optional(),
				limit: z.number().int().min(1).max(50).optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('applications:read', async (input) =>
			listApplications(db, actor.userId, {
				status: input.status ?? 'all',
				q: input.q,
				page: input.page ?? 1,
				limit: input.limit ?? 20
			})
		)
	);

	server.registerTool(
		'get_application',
		{
			description:
				'Read a single application including timeline events, interviews, offers, and tasks.',
			inputSchema: z.object({ applicationId: z.string().uuid() }),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('applications:read', async ({ applicationId }) => {
			const detail = await getApplicationDetail(db, actor.userId, applicationId);
			if (!detail) throw new Error('Application not found.');
			return detail;
		})
	);

	server.registerTool(
		'preview_job_upserts',
		{
			description:
				'Dry-run preview for upserting discovered opportunities. Returns expiring previewId, checksum, and duplicate conflict warnings before commit.',
			inputSchema: jobUpsertPreviewSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('jobs:write', async (input) => previewJobUpsertBatch(db, actor.userId, input.items))
	);

	server.registerTool(
		'commit_job_upserts',
		{
			description: 'Commit a previously previewed job upsert batch using previewId and checksum.',
			inputSchema: jobUpsertCommitSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('jobs:write', async (input) => commitJobUpsertBatch(db, actorCtx, input))
	);

	server.registerTool(
		'archive_opportunity',
		{
			description:
				'Reversibly archive an opportunity with an explicit reason and verification date.',
			inputSchema: archiveJobSchema.extend({ jobId: z.string().uuid() }),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('jobs:write', async ({ jobId, ...rest }) => archiveJob(db, actorCtx, jobId, rest))
	);

	server.registerTool(
		'mark_application_submitted',
		{
			description:
				'Record an application that the owner already confirmed submitting externally. NEVER submits externally.',
			inputSchema: markAppliedSchema.extend({ jobId: z.string().uuid() }),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('applications:write', async ({ jobId, ...rest }) =>
			markJobAsApplied(db, actorCtx, jobId, rest)
		)
	);

	server.registerTool(
		'record_application_event',
		{
			description: 'Append an immutable evidence-backed timeline event to an application.',
			inputSchema: applicationEventCreateSchema.extend({ applicationId: z.string().uuid() }),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('applications:write', async ({ applicationId, ...rest }) =>
			addApplicationEvent(db, actorCtx, applicationId, rest)
		)
	);

	server.registerTool(
		'upsert_email_events',
		{
			description:
				'Record minimized email metadata events with messageId deduplication and ambiguous review queueing.',
			inputSchema: emailEventUpsertBatchSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('email-events:write', async (input) => upsertEmailEventsBatch(db, actorCtx, input.events))
	);

	server.registerTool(
		'record_sync_run',
		{
			description:
				'Record a completed or partial external sync run summary with counts and checkpoint.',
			inputSchema: z.object({
				source: z.string().min(1).max(80),
				status: z.enum(['completed', 'partial', 'failed']),
				recordsRead: z.number().int().min(0).default(0),
				createdCount: z.number().int().min(0).default(0),
				updatedCount: z.number().int().min(0).default(0),
				skippedCount: z.number().int().min(0).default(0),
				reviewCount: z.number().int().min(0).default(0),
				errorCount: z.number().int().min(0).default(0),
				checkpointCursor: z.string().max(255).nullable().optional()
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
		},
		wrap('sync-runs:write', async (input) => {
			const started = await startSyncRun(db, actorCtx, {
				source: input.source,
				checkpointCursor: input.checkpointCursor ?? null
			});
			return finishSyncRun(db, actorCtx, started.id, input);
		})
	);

	server.registerTool(
		'list_contacts',
		{
			description: 'List company and recruiter contacts with explicit verification flags.',
			inputSchema: z.object({
				q: z.string().max(120).optional(),
				verifiedOnly: z.boolean().optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('contacts:read', async (input) => listContacts(db, actor.userId, input))
	);

	server.registerTool(
		'upsert_contact',
		{
			description: 'Create or update a recruiter/company contact while preserving owner notes.',
			inputSchema: contactUpsertSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('contacts:write', async (input) => upsertContact(db, actorCtx, input))
	);

	server.registerTool(
		'list_tasks',
		{
			description: 'List open, snoozed, or completed workspace tasks.',
			inputSchema: z.object({
				status: z.enum(['all', 'open', 'done', 'snoozed', 'dismissed']).optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('tasks:read', async (input) =>
			listTasks(db, actor.userId, { status: input.status ?? 'open' })
		)
	);

	server.registerTool(
		'upsert_task',
		{
			description:
				'Create a new task or snooze/reschedule an existing task. Assistants cannot mark tasks complete.',
			inputSchema: z.object({
				taskId: z.string().uuid().optional(),
				title: taskCreateSchema.shape.title.optional(),
				kind: taskCreateSchema.shape.kind.optional(),
				dueDate: taskCreateSchema.shape.dueDate.optional(),
				reason: taskCreateSchema.shape.reason.optional(),
				estimatedMinutes: taskCreateSchema.shape.estimatedMinutes.optional(),
				snoozedUntilDate: z.string().optional(),
				expectedVersion: z.number().int().min(1).optional()
			}),
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
		},
		wrap('tasks:write', async (input) => {
			if (input.taskId) {
				return updateTask(db, actorCtx, input.taskId, {
					status: input.snoozedUntilDate ? 'snoozed' : undefined,
					snoozedUntilDate: input.snoozedUntilDate ?? null,
					dueDate: input.dueDate ?? undefined,
					title: input.title,
					reason: input.reason,
					estimatedMinutes: input.estimatedMinutes,
					expectedVersion: input.expectedVersion
				});
			}
			if (!input.title || !input.reason) {
				throw new Error('title and reason are required when creating a task.');
			}
			return createTask(db, actorCtx, {
				title: input.title,
				kind: input.kind ?? 'custom',
				dueDate: input.dueDate ?? null,
				reason: input.reason,
				estimatedMinutes: input.estimatedMinutes ?? 15
			});
		})
	);

	server.registerTool(
		'upsert_daily_plan',
		{
			description: 'Create or update a Tris-authored daily plan for a target local date.',
			inputSchema: dailyPlanUpsertSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('tasks:write', async (input) => upsertDailyPlan(db, actorCtx, input))
	);

	server.registerTool(
		'get_recent_audit',
		{
			description: 'Read recent redacted audit log entries (bounded up to 50).',
			inputSchema: z.object({
				entityType: z.string().max(40).optional(),
				limit: z.number().int().min(1).max(50).optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('audit:read', async (input) =>
			listAuditEntries(db, actor.userId, {
				entityType: input.entityType,
				limit: Math.min(50, input.limit ?? 25)
			})
		)
	);

	server.registerTool(
		'get_preparation_today',
		{
			description:
				'Read-only retrieval of today’s 4 daily preparation slots, assigned tasks, due spaced-review queue, and 7-day practice summary.',
			inputSchema: z.object({
				date: z
					.string()
					.regex(/^\d{4}-\d{2}-\d{2}$/)
					.optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:read', async ({ date }) => getPreparationToday(db, actor.userId, date))
	);

	server.registerTool(
		'list_preparation_items',
		{
			description:
				'List preparation bank items with category/day/review/archive filters and cursor pagination.',
			inputSchema: z.object({
				filters: z
					.object({
						category: z.string().trim().min(2).max(40).optional(),
						needsReview: z.boolean().optional(),
						dayNumber: z.number().int().min(1).max(365).optional(),
						includeArchived: z.boolean().optional(),
						q: z.string().trim().max(120).optional()
					})
					.optional(),
				limit: z.number().int().min(1).max(50).optional(),
				cursor: z.string().trim().max(300).optional()
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:read', async (input) =>
			listPreparationItems(db, actor.userId, {
				category:
					input.filters?.category && input.filters.category !== 'all'
						? input.filters.category
						: undefined,
				needsReview: input.filters?.needsReview,
				dayNumber: input.filters?.dayNumber,
				includeArchived: input.filters?.includeArchived ?? false,
				q: input.filters?.q,
				limit: input.limit ?? 20,
				cursor: input.cursor
			})
		)
	);

	server.registerTool(
		'get_preparation_item',
		{
			description:
				'Read full preparation item details, version history, append-only attempt history, and linked factual career evidence.',
			inputSchema: z.object({
				id: z.string().trim().min(1).max(80)
			}),
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:read', async ({ id }) => {
			const detail = await getPreparationItemDetail(db, actor.userId, id);
			if (!detail) throw new Error('Preparation item not found.');
			return detail;
		})
	);

	server.registerTool(
		'get_practice_summary',
		{
			description:
				'Read practice velocity, average confidence, category progress, and review due items over a range without inflating application counts.',
			inputSchema: prepSummaryQuerySchema,
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:read', async ({ range }) => getPracticeSummary(db, actor.userId, range))
	);

	server.registerTool(
		'preview_preparation_import',
		{
			description:
				'Dry-run validate a versioned JSON preparation bank by stableId, detecting changes while preserving completed attempt history.',
			inputSchema: prepImportPreviewSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:write', async (input) => previewPreparationImport(db, actorCtx, input))
	);

	server.registerTool(
		'commit_preparation_import',
		{
			description:
				'Commit a validated preparation bank preview using previewId, checksum, and optional idempotent operationId.',
			inputSchema: prepImportCommitSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:write', async (input) => commitPreparationImport(db, actorCtx, input))
	);

	server.registerTool(
		'upsert_preparation_assignments',
		{
			description:
				'Assign up to 4 preparation bank stableIds (at most one per category slot) to a daily plan using expectedVersion and idempotent operationId. Cannot mark owner practice done.',
			inputSchema: prepAssignmentUpsertSchema,
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
		},
		wrap('prep:write', async (input) => upsertPreparationAssignments(db, actorCtx, input))
	);

	return server;
}

export function buildProtectedResourceMetadata(
	origin: string,
	config: { resourceUrl?: string; issuer?: string } = {}
) {
	const resource = config.resourceUrl ?? `${origin}/mcp`;
	return {
		resource,
		authorization_servers: config.issuer ? [config.issuer] : [],
		scopes_supported: [...API_SCOPES],
		bearer_methods_supported: ['header'],
		resource_name: 'Proofline MCP Server',
		resource_documentation: `${origin}/api/v1/openapi.json`
	};
}
