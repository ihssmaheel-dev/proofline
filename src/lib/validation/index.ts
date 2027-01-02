import { z } from 'zod';
import {
	API_SCOPES,
	APPLICATION_STATUSES,
	OPPORTUNITY_STAGES,
	PREP_RESULT_STATUSES,
	TASK_STATUSES,
	VISA_CATEGORIES,
	WORK_MODES
} from '#lib/server/db/schema';
import { isValidIsoDate, isValidTimeZone } from '#lib/server/domain/dates';
import { isSafeHttpUrl } from '#lib/utils/url';

export const isoDateSchema = z
	.string()
	.refine(isValidIsoDate, 'Must be a valid ISO YYYY-MM-DD date');

export const safeUrlSchema = z
	.string()
	.trim()
	.max(2048)
	.refine(isSafeHttpUrl, 'Must be a valid http or https URL');

export const opportunityStageSchema = z.enum(OPPORTUNITY_STAGES);
export const visaCategorySchema = z.enum(VISA_CATEGORIES);
export const workModeSchema = z.enum(WORK_MODES);
export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);
export const taskStatusSchema = z.enum(TASK_STATUSES);
export const apiScopeSchema = z.enum(API_SCOPES);

export const jobCreateSchema = z.object({
	companyName: z.string().trim().min(1).max(160),
	title: z.string().trim().min(2).max(200),
	country: z.string().trim().min(2).max(64),
	city: z.string().trim().max(120).nullable().optional(),
	workMode: workModeSchema.default('unknown'),
	employmentType: z.string().trim().max(40).default('full_time'),
	experienceMinYears: z.number().int().min(0).max(30).nullable().optional(),
	experienceMaxYears: z.number().int().min(0).max(40).nullable().optional(),
	experienceText: z.string().trim().max(240).nullable().optional(),
	salaryMin: z.number().int().min(0).nullable().optional(),
	salaryMax: z.number().int().min(0).nullable().optional(),
	salaryCurrency: z.string().trim().max(10).nullable().optional(),
	salaryPeriod: z.enum(['year', 'month', 'hour']).nullable().optional(),
	salaryText: z.string().trim().max(240).nullable().optional(),
	officialUrl: safeUrlSchema.nullable().optional(),
	externalRequisitionId: z.string().trim().max(160).nullable().optional(),
	sourceName: z.string().trim().min(1).max(80).default('manual'),
	sourceStatus: z.enum(['active', 'closed', 'expired', 'unknown']).default('active'),
	opportunityStage: opportunityStageSchema.optional(),
	postedAt: isoDateSchema.nullable().optional(),
	freshnessText: z.string().trim().max(120).nullable().optional(),
	checkedAt: z.string().trim().max(64).nullable().optional(),
	closingAt: isoDateSchema.nullable().optional(),
	visaCategory: visaCategorySchema.default('unknown'),
	visaEvidence: z.string().trim().max(1000).nullable().optional(),
	visaVerifiedAt: z.string().trim().max(64).nullable().optional(),
	technicalFitText: z.string().trim().max(1000).nullable().optional(),
	whyItFits: z.string().trim().max(1500).nullable().optional(),
	gapsToConfirm: z.string().trim().max(1500).nullable().optional(),
	bestEvidenceText: z.string().trim().max(1500).nullable().optional(),
	priorityTier: z.enum(['high', 'medium', 'low']).default('medium'),
	verificationTier: z
		.enum(['verified_official', 'verified_secondary', 'unverified'])
		.default('unverified'),
	manualNotes: z.string().trim().max(4000).nullable().optional(),
	legacyId: z.string().trim().max(80).nullable().optional()
});

export const jobPatchSchema = jobCreateSchema
	.omit({ companyName: true })
	.partial()
	.extend({
		expectedVersion: z.number().int().min(1).optional(),
		archiveReason: z.string().trim().max(500).nullable().optional()
	});

export const jobUpsertBatchItemSchema = z.object({
	externalId: z.string().trim().max(160).nullable().optional(),
	legacyId: z.string().trim().max(80).nullable().optional(),
	company: z.string().trim().min(1).max(160),
	role: z.string().trim().min(2).max(200),
	country: z.string().trim().min(2).max(64),
	location: z.string().trim().max(160).nullable().optional(),
	workMode: workModeSchema.optional(),
	sourceUrl: safeUrlSchema.nullable().optional(),
	sourceProvider: z.string().trim().max(80).default('tris_research'),
	postedAt: isoDateSchema.nullable().optional(),
	freshnessText: z.string().trim().max(120).nullable().optional(),
	verification: z
		.object({
			state: z
				.enum(['verified_official', 'verified_secondary', 'unverified'])
				.default('unverified'),
			checkedAt: z.string().trim().max(64).nullable().optional(),
			limitation: z.string().trim().max(500).nullable().optional()
		})
		.optional(),
	visa: z
		.object({
			status: visaCategorySchema.default('unknown'),
			evidence: z.string().trim().max(1000).nullable().optional()
		})
		.optional(),
	experienceMinYears: z.number().int().min(0).max(30).nullable().optional(),
	experienceMaxYears: z.number().int().min(0).max(40).nullable().optional(),
	experienceText: z.string().trim().max(240).nullable().optional(),
	salaryText: z.string().trim().max(240).nullable().optional(),
	whyItFits: z.string().trim().max(1500).nullable().optional(),
	gapsToConfirm: z.string().trim().max(1500).nullable().optional(),
	bestEvidenceText: z.string().trim().max(1500).nullable().optional(),
	notes: z.string().trim().max(4000).nullable().optional()
});

export const jobUpsertPreviewSchema = z.object({
	items: z.array(jobUpsertBatchItemSchema).min(1).max(50)
});

export const jobUpsertCommitSchema = z.object({
	previewId: z.string().uuid(),
	checksum: z.string().min(16).max(128)
});

export const markAppliedSchema = z.object({
	actuallySubmitted: z.literal(true, {
		error: 'Explicit confirmation actuallySubmitted=true is required to record an application.'
	}),
	appliedDate: isoDateSchema.nullable().optional(),
	appliedDateUnknown: z.boolean().optional().default(false),
	applicationUrl: safeUrlSchema.nullable().optional(),
	resumeVersion: z.string().trim().max(120).nullable().optional(),
	sourceName: z.string().trim().max(80).default('official_portal'),
	notes: z.string().trim().max(2000).nullable().optional(),
	followUpDays: z.number().int().min(1).max(60).optional(),
	createNewAttempt: z.boolean().optional().default(false),
	attemptReason: z.string().trim().max(300).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const archiveJobSchema = z.object({
	reason: z.string().trim().min(2).max(500),
	verifiedAt: z.string().trim().max(64).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const applicationCreateSchema = z.object({
	companyName: z.string().trim().min(1).max(160),
	roleTitle: z.string().trim().min(2).max(200),
	country: z.string().trim().max(64).nullable().optional(),
	location: z.string().trim().max(160).nullable().optional(),
	workMode: workModeSchema.default('unknown'),
	status: applicationStatusSchema.default('applied'),
	actuallySubmitted: z.boolean().optional(),
	appliedDate: isoDateSchema.nullable().optional(),
	applicationUrl: safeUrlSchema.nullable().optional(),
	sourceName: z.string().trim().min(1).max(80).default('manual'),
	resumeVersion: z.string().trim().max(120).nullable().optional(),
	notes: z.string().trim().max(4000).nullable().optional(),
	legacyId: z.string().trim().max(80).nullable().optional()
});

export const applicationNotesPatchSchema = z.object({
	notes: z.string().trim().max(4000).nullable(),
	expectedVersion: z.number().int().min(1).optional()
});

export const applicationStatusUpdateSchema = z.object({
	status: applicationStatusSchema,
	observedAt: z.string().trim().max(64).optional(),
	evidence: z.string().trim().min(2).max(1000),
	note: z.string().trim().max(2000).nullable().optional(),
	sourceMessageId: z.string().trim().max(255).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const applicationEventCreateSchema = z.object({
	eventType: z.string().trim().min(2).max(80),
	happenedAt: z.string().trim().max(64).optional(),
	sourceType: z.enum(['manual', 'email', 'tris', 'import']).default('manual'),
	sourceMessageId: z.string().trim().max(255).nullable().optional(),
	note: z.string().trim().min(1).max(2000),
	metadata: z.record(z.string(), z.unknown()).optional()
});

export const interviewCreateSchema = z.object({
	roundLabel: z.string().trim().min(1).max(120),
	scheduledDate: isoDateSchema,
	scheduledTime: z.string().regex(/^\d{2}:\d{2}$/, 'Must be HH:MM 24h format'),
	originalTimezone: z.string().trim().min(2).max(64).default('Asia/Kolkata'),
	durationMinutes: z.number().int().min(10).max(480).default(45),
	format: z.enum(['video', 'phone', 'onsite', 'take_home', 'async']).default('video'),
	interviewerName: z.string().trim().max(120).nullable().optional(),
	interviewerRole: z.string().trim().max(120).nullable().optional(),
	meetingUrl: safeUrlSchema.nullable().optional(),
	prepNotes: z.string().trim().max(3000).nullable().optional()
});

export const interviewPatchSchema = z.object({
	status: z.enum(['scheduled', 'completed', 'cancelled', 'rescheduled', 'no_show']).optional(),
	feedbackNotes: z.string().trim().max(3000).nullable().optional(),
	resultDate: isoDateSchema.nullable().optional(),
	nextStep: z.string().trim().max(500).nullable().optional(),
	prepNotes: z.string().trim().max(3000).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const offerCreateSchema = z.object({
	offerDate: isoDateSchema,
	decisionDeadline: isoDateSchema.nullable().optional(),
	currency: z.string().trim().min(3).max(8).default('USD'),
	annualBase: z.number().int().min(0).nullable().optional(),
	annualBonus: z.number().int().min(0).nullable().optional(),
	otherCash: z.number().int().min(0).nullable().optional(),
	equityText: z.string().trim().max(400).nullable().optional(),
	benefitsText: z.string().trim().max(1000).nullable().optional(),
	relocationSupport: z.string().trim().max(400).nullable().optional(),
	visaSupport: z.string().trim().max(400).nullable().optional(),
	status: z.enum(['pending', 'accepted', 'declined', 'expired', 'withdrawn']).default('pending'),
	notes: z.string().trim().max(2000).nullable().optional()
});

export const offerPatchSchema = offerCreateSchema.partial().extend({
	expectedVersion: z.number().int().min(1).optional()
});

export const contactUpsertSchema = z.object({
	id: z.string().uuid().optional(),
	companyName: z.string().trim().max(160).nullable().optional(),
	name: z.string().trim().min(1).max(160),
	roleTitle: z.string().trim().max(160).nullable().optional(),
	contextText: z.string().trim().max(500).nullable().optional(),
	publicWorkEmail: z.string().trim().email().max(200).nullable().optional(),
	verifiedProfileUrl: safeUrlSchema.nullable().optional(),
	sourceUrl: safeUrlSchema.nullable().optional(),
	confidence: z.enum(['verified_public', 'company_verified', 'unverified']).default('unverified'),
	isVerified: z.boolean().default(false),
	notes: z.string().trim().max(2000).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const companyUpsertSchema = z.object({
	id: z.string().uuid().optional(),
	name: z.string().trim().min(1).max(160),
	country: z.string().trim().max(64).nullable().optional(),
	city: z.string().trim().max(120).nullable().optional(),
	industry: z.string().trim().max(120).nullable().optional(),
	careersUrl: safeUrlSchema.nullable().optional(),
	websiteUrl: safeUrlSchema.nullable().optional(),
	researchStatus: z
		.enum(['discovered', 'verified', 'target', 'paused', 'ineligible'])
		.default('discovered'),
	interestLevel: z.enum(['high', 'medium', 'low']).default('medium'),
	sponsorTrackRecord: z
		.enum(['confirmed_sponsor', 'possible', 'unknown', 'no_sponsorship'])
		.default('unknown'),
	source: z.string().trim().max(120).default('manual'),
	notes: z.string().trim().max(3000).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const taskCreateSchema = z.object({
	title: z.string().trim().min(2).max(200),
	kind: z
		.enum(['apply', 'follow_up', 'interview_prep', 'practice', 'open_source', 'research', 'custom'])
		.default('custom'),
	linkedEntityType: z
		.enum(['job', 'application', 'contact', 'interview', 'prep_item', 'prep_assignment'])
		.nullable()
		.optional(),
	linkedEntityId: z.string().trim().max(80).nullable().optional(),
	dueDate: isoDateSchema.nullable().optional(),
	priority: z.number().int().min(1).max(3).default(2),
	reason: z.string().trim().min(2).max(500),
	estimatedMinutes: z.number().int().min(5).max(480).default(15),
	sourceEvidence: z.string().trim().max(500).nullable().optional(),
	dedupKey: z.string().trim().max(160).nullable().optional(),
	operationId: z.string().trim().min(4).max(120).optional()
});

export const taskPatchSchema = z.object({
	status: taskStatusSchema.optional(),
	snoozedUntilDate: isoDateSchema.nullable().optional(),
	dueDate: isoDateSchema.nullable().optional(),
	title: z.string().trim().min(2).max(200).optional(),
	reason: z.string().trim().min(2).max(500).optional(),
	estimatedMinutes: z.number().int().min(5).max(480).optional(),
	expectedVersion: z.number().int().min(1).optional()
});

export const dailyPlanUpsertSchema = z.object({
	planDate: isoDateSchema,
	objective: z.string().trim().min(2).max(400),
	taskIds: z.array(z.string().uuid()).max(10),
	rationale: z.string().trim().min(2).max(1000),
	reflectionNotes: z.string().trim().max(2000).nullable().optional(),
	expectedVersion: z.number().int().min(1).optional(),
	operationId: z.string().trim().min(4).max(120).optional()
});

export const emailEventUpsertBatchSchema = z.object({
	events: z
		.array(
			z.object({
				provider: z.string().trim().min(1).max(40).default('gmail'),
				accountKey: z.string().trim().min(1).max(80).default('primary'),
				messageId: z.string().trim().min(1).max(255),
				threadId: z.string().trim().max(255).nullable().optional(),
				happenedAt: z.string().trim().min(4).max(64),
				senderMinimized: z.string().trim().min(1).max(160),
				subjectMinimized: z.string().trim().min(1).max(240),
				classification: z.enum([
					'application_receipt',
					'employer_reply',
					'interview_invite',
					'assessment',
					'offer',
					'rejection',
					'recruiter_outreach',
					'ambiguous',
					'other'
				]),
				sourceUrl: safeUrlSchema.nullable().optional(),
				linkedApplicationId: z.string().uuid().nullable().optional()
			})
		)
		.min(1)
		.max(100)
});

export const syncRunStartSchema = z.object({
	source: z.string().trim().min(1).max(80),
	checkpointCursor: z.string().trim().max(255).nullable().optional()
});

export const syncRunFinishSchema = z.object({
	status: z.enum(['completed', 'partial', 'failed']),
	recordsRead: z.number().int().min(0).default(0),
	createdCount: z.number().int().min(0).default(0),
	updatedCount: z.number().int().min(0).default(0),
	skippedCount: z.number().int().min(0).default(0),
	reviewCount: z.number().int().min(0).default(0),
	errorCount: z.number().int().min(0).default(0),
	checkpointCursor: z.string().trim().max(255).nullable().optional(),
	summary: z.record(z.string(), z.unknown()).optional()
});

export const careerEvidenceCreateSchema = z.object({
	category: z.enum(['production', 'personal', 'certification', 'story']).default('production'),
	title: z.string().trim().min(2).max(200),
	organizationOrProject: z.string().trim().min(1).max(160),
	summary: z.string().trim().min(2).max(2000),
	impactMetrics: z.string().trim().max(500).nullable().optional(),
	techStack: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
	url: safeUrlSchema.nullable().optional()
});

export const preferencesUpdateSchema = z.object({
	timezone: z
		.string()
		.trim()
		.min(2)
		.max(64)
		.default('Asia/Kolkata')
		.refine(isValidTimeZone, 'Must be a valid IANA timezone (e.g. Asia/Kolkata, Europe/Berlin)'),
	weeklyTarget: z.number().int().min(1).max(50).default(10),
	followUpDays: z.number().int().min(1).max(30).default(5),
	secondFollowUpDays: z.number().int().min(2).max(60).default(10),
	dailyActionMinutes: z.number().int().min(15).max(240).default(45),
	offerTargetDate: isoDateSchema.nullable().optional(),
	theme: z.enum(['light', 'dark', 'system']).default('system'),
	density: z.enum(['dense', 'comfortable']).default('comfortable'),
	defaultResumeVersion: z.string().trim().min(1).max(120),
	sourcePolicyNote: z.string().trim().max(500)
});

export const apiCredentialCreateSchema = z.object({
	name: z.string().trim().min(2).max(80),
	scopes: z.array(apiScopeSchema).min(1),
	expiresInDays: z.number().int().min(1).max(365).nullable().optional()
});

export const prepCategorySchema = z
	.string()
	.trim()
	.min(2)
	.max(40)
	.regex(/^[a-z0-9_]+$/i, 'Category slug may contain only letters, numbers, and underscores.');
export const prepResultStatusSchema = z.enum(PREP_RESULT_STATUSES);

const prepInterviewEntrySchema = z.object({
	id: z.string().trim().min(2).max(40),
	category: z.enum(['behavioral', 'technical']),
	question: z.string().trim().min(3).max(2000),
	suggestedAnswer: z.string().trim().min(1).max(8000),
	followUp: z.string().trim().max(1000).nullable().optional()
});

const prepDaySchema = z.object({
	day: z.number().int().min(1).max(365),
	theme: z.string().trim().min(1).max(160),
	interview: z.array(prepInterviewEntrySchema).min(1).max(10),
	english: z.object({
		id: z.string().trim().min(2).max(40),
		minutes: z.number().int().min(1).max(120),
		task: z.string().trim().min(3).max(2000),
		completion: z.string().trim().min(1).max(2000)
	}),
	coding: z.object({
		id: z.string().trim().min(2).max(40),
		minutes: z.number().int().min(1).max(180),
		language: z.string().trim().min(1).max(60),
		prompt: z.string().trim().min(3).max(4000),
		examples: z.string().trim().min(1).max(2000),
		rule: z.string().trim().min(1).max(2000)
	})
});

export const prepBankJsonSchema = z
	.object({
		schemaVersion: z.number().int().min(1).max(10),
		scope: z.string().trim().max(1000).optional(),
		guidance: z.string().trim().max(4000).optional(),
		days: z.array(prepDaySchema).min(1).max(365)
	})
	.superRefine((bank, ctx) => {
		const seenIds = new Set<string>();
		const addId = (rawId: string, path: (string | number)[]) => {
			const clean = rawId.trim().toUpperCase();
			if (seenIds.has(clean)) {
				ctx.addIssue({
					code: z.ZodIssueCode.custom,
					path,
					message: `Duplicate preparation item id "${rawId}" in bank payload.`
				});
			}
			seenIds.add(clean);
		};

		bank.days.forEach((day, dIdx) => {
			day.interview.forEach((q, qIdx) => {
				addId(q.id, ['days', dIdx, 'interview', qIdx, 'id']);
			});
			addId(day.english.id, ['days', dIdx, 'english', 'id']);
			addId(day.coding.id, ['days', dIdx, 'coding', 'id']);
		});
	});

export const prepImportPreviewSchema = z.object({
	sourceName: z.string().trim().min(1).max(200).default('interview-bank.json'),
	bank: prepBankJsonSchema
});

export const prepImportCommitSchema = z.object({
	previewId: z.string().uuid(),
	checksum: z.string().trim().min(16).max(128),
	backupConfirmed: z.boolean().default(true),
	operationId: z.string().trim().min(4).max(120).optional()
});

export const prepCategoryCreateSchema = z.object({
	label: z.string().trim().min(2).max(50),
	defaultMinutes: z.number().int().min(1).max(180).default(10),
	includeInDaily: z.boolean().default(true)
});

export const prepItemCreateSchema = z.object({
	category: prepCategorySchema,
	stableId: z.string().trim().min(2).max(40).optional(),
	dayNumber: z.number().int().min(1).max(365).default(1),
	theme: z.string().trim().min(1).max(160).default('Custom Practice'),
	prompt: z.string().trim().min(3).max(4000),
	suggestedAnswer: z.string().trim().max(8000).nullable().optional(),
	followUp: z.string().trim().max(1000).nullable().optional(),
	examplesText: z.string().trim().max(2000).nullable().optional(),
	ruleText: z.string().trim().max(2000).nullable().optional(),
	language: z.string().trim().max(60).nullable().optional(),
	estimatedMinutes: z.number().int().min(1).max(180).default(10),
	assignToday: z.boolean().default(false)
});

export const prepAttemptCreateSchema = z.object({
	prepItemId: z.string().trim().min(1).max(80),
	prepAssignmentId: z.string().uuid().nullable().optional(),
	responseText: z.string().trim().max(12000).nullable().optional(),
	revealedAnswer: z.boolean().default(false),
	followUpNotes: z.string().trim().max(4000).nullable().optional(),
	resultStatus: prepResultStatusSchema.default('completed'),
	confidence: z.number().int().min(1).max(5).default(4),
	evidenceId: z.string().uuid().nullable().optional(),
	evidenceNote: z.string().trim().max(1000).nullable().optional(),
	minutesSpent: z.number().int().min(1).max(240).nullable().optional(),
	markTaskDone: z.boolean().default(true)
});

export const prepAssignmentUpsertSchema = z.object({
	date: isoDateSchema,
	stableIds: z.array(z.string().trim().min(2).max(40)).min(1).max(12),
	operationId: z.string().trim().min(4).max(120),
	expectedVersion: z.number().int().min(1).optional()
});

export const prepItemsQuerySchema = z.object({
	category: z.union([z.literal('all'), prepCategorySchema]).default('all'),
	needsReview: z.boolean().optional(),
	dayNumber: z.number().int().min(1).max(365).optional(),
	includeArchived: z.boolean().default(false),
	q: z.string().trim().max(120).optional(),
	limit: z.number().int().min(1).max(50).default(20),
	cursor: z.string().trim().max(300).optional()
});

export const prepSummaryQuerySchema = z.object({
	range: z.enum(['7d', '30d', '90d', 'all']).default('30d')
});

export const prepItemArchiveSchema = z.object({
	archived: z.boolean(),
	expectedVersion: z.number().int().min(1).optional()
});
