import { z } from 'zod';
import {
	applicationCreateSchema,
	applicationEventCreateSchema,
	applicationStatusUpdateSchema,
	archiveJobSchema,
	companyUpsertSchema,
	contactUpsertSchema,
	dailyPlanUpsertSchema,
	emailEventUpsertBatchSchema,
	interviewCreateSchema,
	interviewPatchSchema,
	jobCreateSchema,
	jobPatchSchema,
	jobUpsertCommitSchema,
	jobUpsertPreviewSchema,
	markAppliedSchema,
	offerCreateSchema,
	offerPatchSchema,
	prepAssignmentUpsertSchema,
	prepAttemptCreateSchema,
	prepImportCommitSchema,
	prepImportPreviewSchema,
	prepItemArchiveSchema,
	syncRunFinishSchema,
	syncRunStartSchema,
	taskCreateSchema,
	taskPatchSchema
} from '#lib/validation';

function schemaObject(schema: z.ZodType) {
	return z.toJSONSchema(schema, {
		target: 'openapi-3.0',
		unrepresentable: 'any'
	});
}

function jsonRequest(schema: z.ZodType, required = true) {
	return {
		required,
		content: {
			'application/json': {
				schema: schemaObject(schema)
			}
		}
	};
}

export function buildOpenApiDocument(baseUrl = 'https://proofline.example.invalid') {
	return {
		openapi: '3.1.0',
		info: {
			title: 'Proofline API',
			version: '1.0.0',
			description:
				'Private, owner-scoped Proofline REST API generated directly from Zod runtime contracts. Requires owner session or scoped integration bearer token.'
		},
		servers: [{ url: `${baseUrl.replace(/\/$/, '')}/api/v1` }],
		components: {
			securitySchemes: {
				BearerAuth: {
					type: 'http',
					scheme: 'bearer',
					description: 'Scoped Proofline integration credential (cs_live_...) or OAuth token.'
				}
			}
		},
		security: [{ BearerAuth: [] }],
		paths: {
			'/health': {
				get: {
					summary: 'Minimal liveness probe',
					security: [],
					responses: { '200': { description: 'Service is healthy' } }
				}
			},
			'/me': {
				get: {
					summary: 'Current authenticated actor and granted scopes',
					responses: { '200': { description: 'Actor identity and scopes' } }
				}
			},
			'/overview': {
				get: {
					summary: 'Computed Today overview metrics, daily plan, and shortlist',
					responses: { '200': { description: 'Overview payload with asOf timestamp' } }
				}
			},
			'/search': {
				get: {
					summary: 'Unified workspace search across jobs, applications, contacts, and companies',
					responses: { '200': { description: 'Search matches grouped by entity type' } }
				}
			},
			'/export': {
				get: {
					summary:
						'Download full workspace JSON snapshot or formula-safe entity CSV (owner session only)',
					responses: {
						'200': { description: 'JSON snapshot or CSV export attachment' },
						'403': { description: 'Forbidden for non-owner bearer tokens' }
					}
				}
			},
			'/jobs': {
				get: {
					summary: 'List filtered and paginated opportunities',
					responses: { '200': { description: 'Paginated opportunities list' } }
				},
				post: {
					summary: 'Create a single opportunity record with evidence-backed scoring',
					requestBody: jsonRequest(jobCreateSchema),
					responses: {
						'201': { description: 'Opportunity created' },
						'409': { description: 'Duplicate canonical URL' },
						'422': { description: 'Validation error' }
					}
				}
			},
			'/jobs/{id}': {
				get: {
					summary: 'Get full opportunity detail, score breakdown, sources, and audit history',
					responses: {
						'200': { description: 'Opportunity detail' },
						'404': { description: 'Not found' }
					}
				},
				patch: {
					summary: 'Update opportunity fields with optimistic concurrency expectedVersion',
					requestBody: jsonRequest(jobPatchSchema),
					responses: {
						'200': { description: 'Updated' },
						'409': { description: 'Version conflict' }
					}
				}
			},
			'/jobs/upsert-batch/preview': {
				post: {
					summary: 'Dry-run preview for batch job upserts with duplicate detection',
					requestBody: jsonRequest(jobUpsertPreviewSchema),
					responses: {
						'200': { description: 'Expiring preview with checksum and per-row operations' }
					}
				}
			},
			'/jobs/upsert-batch/commit': {
				post: {
					summary: 'Commit a previously previewed batch using previewId and checksum',
					requestBody: jsonRequest(jobUpsertCommitSchema),
					responses: {
						'200': { description: 'Batch outcomes' },
						'409': { description: 'Expired or checksum mismatch' }
					}
				}
			},
			'/jobs/{id}/mark-applied': {
				post: {
					summary: 'Record confirmed external application submission (never auto-applies)',
					requestBody: jsonRequest(markAppliedSchema),
					responses: {
						'200': { description: 'Linked or created application and scheduled follow-up' }
					}
				}
			},
			'/jobs/{id}/archive': {
				post: {
					summary: 'Archive opportunity with explicit reason',
					requestBody: jsonRequest(archiveJobSchema),
					responses: { '200': { description: 'Archived' } }
				}
			},
			'/jobs/{id}/restore': {
				post: {
					summary: 'Restore an archived opportunity back to active pipeline',
					responses: { '200': { description: 'Restored' } }
				}
			},
			'/applications': {
				get: {
					summary:
						'List applications with stage counts and pagination (or calendar view via ?view=calendar)',
					responses: { '200': { description: 'Applications list or calendar payload' } }
				},
				post: {
					summary:
						'Create a standalone application (requires actuallySubmitted=true unless status is saved)',
					requestBody: jsonRequest(applicationCreateSchema),
					responses: {
						'201': { description: 'Application created' },
						'422': { description: 'Validation error' }
					}
				}
			},
			'/applications/{id}': {
				get: {
					summary: 'Get application detail, events timeline, interviews, offers, and tasks',
					responses: { '200': { description: 'Application detail' } }
				}
			},
			'/applications/{id}/status': {
				patch: {
					summary: 'Transition application status with evidence and optimistic concurrency',
					requestBody: jsonRequest(applicationStatusUpdateSchema),
					responses: { '200': { description: 'Updated application' } }
				}
			},
			'/applications/{id}/events': {
				post: {
					summary: 'Append an immutable timeline event to an application',
					requestBody: jsonRequest(applicationEventCreateSchema),
					responses: { '201': { description: 'Timeline event created' } }
				}
			},
			'/applications/{id}/interviews': {
				post: {
					summary: 'Record an interview with explicit IANA timezone and UTC timestamp',
					requestBody: jsonRequest(interviewCreateSchema),
					responses: { '201': { description: 'Interview recorded' } }
				}
			},
			'/interviews/{id}': {
				patch: {
					summary: 'Update interview status or feedback notes',
					requestBody: jsonRequest(interviewPatchSchema),
					responses: { '200': { description: 'Interview updated' } }
				}
			},
			'/applications/{id}/offers': {
				post: {
					summary: 'Record a written offer on an application',
					requestBody: jsonRequest(offerCreateSchema),
					responses: { '201': { description: 'Offer recorded' } }
				}
			},
			'/offers/{id}': {
				patch: {
					summary: 'Update offer status or terms',
					requestBody: jsonRequest(offerPatchSchema),
					responses: { '200': { description: 'Offer updated' } }
				}
			},
			'/applications/{id}/follow-up': {
				post: {
					summary: 'Schedule a follow-up task linked to an application',
					requestBody: jsonRequest(taskCreateSchema),
					responses: { '201': { description: 'Follow-up scheduled' } }
				}
			},
			'/contacts': {
				get: {
					summary: 'List contacts with verification flags and interactions',
					responses: { '200': { description: 'Contacts list' } }
				}
			},
			'/contacts/upsert': {
				post: {
					summary: 'Create or update a recruiter/company contact',
					requestBody: jsonRequest(contactUpsertSchema),
					responses: { '200': { description: 'Contact upserted' } }
				}
			},
			'/companies': {
				get: {
					summary: 'List researched companies',
					responses: { '200': { description: 'Companies list' } }
				}
			},
			'/companies/upsert': {
				post: {
					summary: 'Create or update a company record',
					requestBody: jsonRequest(companyUpsertSchema),
					responses: { '200': { description: 'Company upserted' } }
				}
			},
			'/tasks': {
				get: {
					summary: 'List tasks',
					responses: { '200': { description: 'Tasks list' } }
				},
				post: {
					summary: 'Create a task',
					requestBody: jsonRequest(taskCreateSchema),
					responses: { '201': { description: 'Task created' } }
				}
			},
			'/tasks/{id}': {
				patch: {
					summary: 'Update or snooze a task (assistant integrations cannot mark done)',
					requestBody: jsonRequest(taskPatchSchema),
					responses: { '200': { description: 'Task updated' } }
				}
			},
			'/daily-plans': {
				get: {
					summary: 'Get today deterministic or authored daily plan',
					responses: { '200': { description: 'Daily plan' } }
				}
			},
			'/daily-plans/upsert': {
				post: {
					summary: 'Upsert a personalized daily plan',
					requestBody: jsonRequest(dailyPlanUpsertSchema),
					responses: { '200': { description: 'Daily plan saved' } }
				}
			},
			'/email-events/upsert-batch': {
				post: {
					summary: 'Upsert minimized Gmail-derived events with deduplication and review queue',
					requestBody: jsonRequest(emailEventUpsertBatchSchema),
					responses: { '200': { description: 'Batch processed' } }
				}
			},
			'/sync-runs': {
				get: {
					summary: 'List sync runs',
					responses: { '200': { description: 'Sync runs list' } }
				}
			},
			'/sync-runs/start': {
				post: {
					summary: 'Start a tracked sync run',
					requestBody: jsonRequest(syncRunStartSchema),
					responses: { '201': { description: 'Sync run started' } }
				}
			},
			'/sync-runs/{id}/finish': {
				post: {
					summary: 'Complete a sync run with checkpoint and counts',
					requestBody: jsonRequest(syncRunFinishSchema),
					responses: { '200': { description: 'Sync run finished' } }
				}
			},
			'/audit': {
				get: {
					summary: 'List recent redacted audit entries',
					responses: { '200': { description: 'Audit entries' } }
				}
			},
			'/preparation/today': {
				get: {
					summary: 'Read today’s 4 preparation slots, review due queue, and 7d practice summary',
					responses: { '200': { description: 'Read-only daily preparation snapshot' } }
				}
			},
			'/preparation/items': {
				get: {
					summary:
						'Cursor-paginated preparation bank items filtered by category, day, review, or search query',
					responses: { '200': { description: 'Preparation bank page' } }
				}
			},
			'/preparation/items/{id}': {
				get: {
					summary: 'Get a single preparation item with versions, attempt history, and evidence',
					responses: {
						'200': { description: 'Preparation item detail' },
						'404': { description: 'Not found' }
					}
				}
			},
			'/preparation/items/{id}/attempts': {
				post: {
					summary: 'Record an owner-only practice attempt and confidence score',
					requestBody: jsonRequest(prepAttemptCreateSchema),
					responses: {
						'201': { description: 'Practice attempt recorded' },
						'403': { description: 'Forbidden for non-owner assistant tokens' }
					}
				}
			},
			'/preparation/items/{id}/archive': {
				post: {
					summary: 'Archive or restore a preparation item while preserving attempt history',
					requestBody: jsonRequest(prepItemArchiveSchema),
					responses: { '200': { description: 'Updated item state' } }
				}
			},
			'/preparation/summary': {
				get: {
					summary: 'Read practice velocity and category breakdown over 7d, 30d, 90d, or all time',
					responses: { '200': { description: 'Practice summary' } }
				}
			},
			'/preparation/import/preview': {
				post: {
					summary: 'Dry-run validate a JSON preparation bank before commit',
					requestBody: jsonRequest(prepImportPreviewSchema),
					responses: { '200': { description: 'Expiring preview with checksum and diffs' } }
				}
			},
			'/preparation/import/commit': {
				post: {
					summary: 'Commit a previewed JSON preparation bank transactionally',
					requestBody: jsonRequest(prepImportCommitSchema),
					responses: {
						'200': { description: 'Committed preparation bank counts' },
						'409': { description: 'Preview expired or checksum mismatch' }
					}
				}
			},
			'/preparation/assignments/upsert': {
				post: {
					summary:
						'Assign up to 4 preparation slots (1 per category) to a daily plan with expectedVersion and operationId',
					requestBody: jsonRequest(prepAssignmentUpsertSchema),
					responses: {
						'200': { description: 'Updated daily preparation snapshot' },
						'409': { description: 'Daily plan version conflict or idempotency mismatch' }
					}
				}
			}
		}
	};
}
