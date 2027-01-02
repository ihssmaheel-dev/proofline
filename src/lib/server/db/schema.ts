import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const OPPORTUNITY_STAGES = [
	'ready',
	'verify_first',
	'saved',
	'applied',
	'archived'
] as const;
export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

export const VISA_CATEGORIES = [
	'explicit_role_sponsor',
	'employer_possible',
	'relocation_only',
	'unknown',
	'not_offered',
	'not_needed'
] as const;
export type VisaCategory = (typeof VISA_CATEGORIES)[number];

export const RECOMMENDATION_LABELS = [
	'apply_first',
	'verify_visa_first',
	'apply_next',
	'stretch',
	'recheck',
	'applied_linked',
	'archived'
] as const;
export type RecommendationLabel = (typeof RECOMMENDATION_LABELS)[number];

export const WORK_MODES = ['remote', 'hybrid', 'onsite', 'unknown'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const APPLICATION_STATUSES = [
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
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const TERMINAL_APPLICATION_STATUSES = new Set<ApplicationStatus>([
	'accepted',
	'rejected',
	'withdrawn',
	'closed'
]);

export const TASK_STATUSES = ['open', 'done', 'snoozed', 'dismissed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const ACTOR_TYPES = ['owner', 'tris', 'cli', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const API_SCOPES = [
	'overview:read',
	'jobs:read',
	'jobs:write',
	'applications:read',
	'applications:write',
	'contacts:read',
	'contacts:write',
	'tasks:read',
	'tasks:write',
	'prep:read',
	'prep:write',
	'resumes:read',
	'resumes:write',
	'email-events:write',
	'sync-runs:write',
	'audit:read'
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const PREP_CATEGORIES = ['behavioral', 'technical', 'english', 'coding'] as const;
export type PrepCategory = (typeof PREP_CATEGORIES)[number];

export const PREP_RESULT_STATUSES = [
	'strong',
	'needs_review',
	'completed',
	'passed',
	'partial',
	'skipped'
] as const;
export type PrepResultStatus = (typeof PREP_RESULT_STATUSES)[number];

const idCol = () =>
	text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID());
const nowIso = () => new Date().toISOString();

export const users = sqliteTable(
	'users',
	{
		id: idCol(),
		email: text('email').notNull(),
		name: text('name').notNull(),
		issuer: text('issuer').notNull().default('local'),
		subject: text('subject').notNull(),
		role: text('role').notNull().default('owner'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_users_email').on(t.email),
		uniqueIndex('uq_users_issuer_subject').on(t.issuer, t.subject),
		check('chk_users_role', sql`${t.role} = 'owner'`)
	]
);

export const sessions = sqliteTable(
	'sessions',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tokenHash: text('token_hash').notNull(),
		authMethod: text('auth_method').notNull().default('local'),
		expiresAt: text('expires_at').notNull(),
		userAgent: text('user_agent'),
		ipHash: text('ip_hash'),
		lastSeenAt: text('last_seen_at').notNull().$defaultFn(nowIso),
		revokedAt: text('revoked_at'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_sessions_token_hash').on(t.tokenHash),
		index('idx_sessions_user_expires').on(t.userId, t.expiresAt)
	]
);

export const oauthStates = sqliteTable(
	'oauth_states',
	{
		state: text('state').primaryKey(),
		codeVerifier: text('code_verifier').notNull(),
		nonce: text('nonce').notNull(),
		provider: text('provider').notNull(),
		redirectTo: text('redirect_to').notNull().default('/today'),
		expiresAt: text('expires_at').notNull(),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [index('idx_oauth_states_expires').on(t.expiresAt)]
);

export const userPreferences = sqliteTable('user_preferences', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	timezone: text('timezone').notNull().default('Asia/Kolkata'),
	weeklyTarget: integer('weekly_target').notNull().default(10),
	followUpDays: integer('follow_up_days').notNull().default(5),
	secondFollowUpDays: integer('second_follow_up_days').notNull().default(10),
	dailyActionMinutes: integer('daily_action_minutes').notNull().default(45),
	offerTargetDate: text('offer_target_date'),
	priorityRegionsJson: text('priority_regions_json')
		.notNull()
		.default('["AE","SG","EU","JP","SA","IN"]'),
	preferredWorkModesJson: text('preferred_work_modes_json')
		.notNull()
		.default('["remote","hybrid","onsite"]'),
	theme: text('theme').notNull().default('system'),
	density: text('density').notNull().default('comfortable'),
	defaultResumeVersion: text('default_resume_version').notNull().default('v2026-fullstack-intl'),
	sourcePolicyNote: text('source_policy_note')
		.notNull()
		.default('Verify official careers links and role-level visa evidence before applying.'),
	updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
});

export const companies = sqliteTable(
	'companies',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		normalizedName: text('normalized_name').notNull(),
		aliasesJson: text('aliases_json').notNull().default('[]'),
		country: text('country'),
		city: text('city'),
		industry: text('industry'),
		careersUrl: text('careers_url'),
		websiteUrl: text('website_url'),
		researchStatus: text('research_status').notNull().default('discovered'),
		interestLevel: text('interest_level').notNull().default('medium'),
		sponsorTrackRecord: text('sponsor_track_record').notNull().default('unknown'),
		source: text('source').notNull().default('manual'),
		notes: text('notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_companies_user_normalized').on(t.userId, t.normalizedName),
		index('idx_companies_user_status').on(t.userId, t.researchStatus)
	]
);

export const jobs = sqliteTable(
	'jobs',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		companyId: text('company_id')
			.notNull()
			.references(() => companies.id, { onDelete: 'restrict' }),
		legacyId: text('legacy_id'),
		title: text('title').notNull(),
		normalizedTitle: text('normalized_title').notNull(),
		country: text('country').notNull(),
		city: text('city'),
		workMode: text('work_mode').notNull().default('unknown'),
		employmentType: text('employment_type').notNull().default('full_time'),
		experienceMinYears: integer('experience_min_years'),
		experienceMaxYears: integer('experience_max_years'),
		experienceText: text('experience_text'),
		salaryMin: integer('salary_min'),
		salaryMax: integer('salary_max'),
		salaryCurrency: text('salary_currency'),
		salaryPeriod: text('salary_period'),
		salaryText: text('salary_text'),
		officialUrl: text('official_url'),
		canonicalUrl: text('canonical_url'),
		externalRequisitionId: text('external_requisition_id'),
		sourceName: text('source_name').notNull().default('manual'),
		sourceStatus: text('source_status').notNull().default('active'),
		opportunityStage: text('opportunity_stage').notNull().default('verify_first'),
		archiveReason: text('archive_reason'),
		postedAt: text('posted_at'),
		freshnessText: text('freshness_text'),
		checkedAt: text('checked_at'),
		closingAt: text('closing_at'),
		visaCategory: text('visa_category').notNull().default('unknown'),
		visaEvidence: text('visa_evidence'),
		visaVerifiedAt: text('visa_verified_at'),
		technicalFitText: text('technical_fit_text'),
		whyItFits: text('why_it_fits'),
		gapsToConfirm: text('gaps_to_confirm'),
		bestEvidenceText: text('best_evidence_text'),
		priorityTier: text('priority_tier').notNull().default('medium'),
		priorityScore: integer('priority_score').notNull().default(0),
		priorScore: integer('prior_score'),
		importedScore: integer('imported_score'),
		recommendation: text('recommendation').notNull().default('verify_visa_first'),
		verificationTier: text('verification_tier').notNull().default('unverified'),
		auditOutcome: text('audit_outcome'),
		verificationLimitation: text('verification_limitation'),
		manualNotes: text('manual_notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_jobs_user_stage').on(t.userId, t.opportunityStage),
		index('idx_jobs_user_country').on(t.userId, t.country),
		index('idx_jobs_user_company').on(t.userId, t.companyId),
		index('idx_jobs_user_norm_title').on(t.userId, t.normalizedTitle),
		index('idx_jobs_user_req_id').on(t.userId, t.externalRequisitionId),
		index('idx_jobs_user_checked_at').on(t.userId, t.checkedAt),
		uniqueIndex('uq_jobs_user_legacy_id')
			.on(t.userId, t.legacyId)
			.where(sql`${t.legacyId} IS NOT NULL`),
		uniqueIndex('uq_jobs_user_canonical_url')
			.on(t.userId, t.canonicalUrl)
			.where(sql`${t.canonicalUrl} IS NOT NULL`),
		check('chk_jobs_score_bounds', sql`${t.priorityScore} >= 0 AND ${t.priorityScore} <= 100`),
		check(
			'chk_jobs_stage',
			sql`${t.opportunityStage} IN ('ready', 'verify_first', 'saved', 'applied', 'archived')`
		),
		check('chk_jobs_work_mode', sql`${t.workMode} IN ('remote', 'hybrid', 'onsite', 'unknown')`),
		check(
			'chk_jobs_visa_category',
			sql`${t.visaCategory} IN ('explicit_role_sponsor', 'employer_possible', 'relocation_only', 'unknown', 'not_offered', 'not_needed')`
		),
		check(
			'chk_jobs_recommendation',
			sql`${t.recommendation} IN ('apply_first', 'verify_visa_first', 'apply_next', 'stretch', 'recheck', 'applied_linked', 'archived')`
		)
	]
);

export const jobSources = sqliteTable(
	'job_sources',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		jobId: text('job_id')
			.notNull()
			.references(() => jobs.id, { onDelete: 'cascade' }),
		provider: text('provider').notNull(),
		sourceUrl: text('source_url').notNull(),
		canonicalUrl: text('canonical_url'),
		externalId: text('external_id'),
		evidenceSnippet: text('evidence_snippet'),
		postedAt: text('posted_at'),
		freshnessText: text('freshness_text'),
		researchedAt: text('researched_at'),
		lastVerifiedAt: text('last_verified_at'),
		verificationTier: text('verification_tier').notNull().default('unverified'),
		auditOutcome: text('audit_outcome'),
		verificationLimitation: text('verification_limitation'),
		isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_job_sources_job').on(t.userId, t.jobId),
		uniqueIndex('uq_job_sources_provider_ext')
			.on(t.userId, t.provider, t.externalId)
			.where(sql`${t.externalId} IS NOT NULL`)
	]
);

export const matchAssessments = sqliteTable(
	'match_assessments',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		jobId: text('job_id')
			.notNull()
			.references(() => jobs.id, { onDelete: 'cascade' }),
		rubricVersion: text('rubric_version').notNull().default('v1.0'),
		totalScore: integer('total_score').notNull(),
		componentScoresJson: text('component_scores_json').notNull(),
		criteriaJson: text('criteria_json').notNull(),
		reasonsJson: text('reasons_json').notNull().default('[]'),
		gapsJson: text('gaps_json').notNull().default('[]'),
		evidenceJson: text('evidence_json').notNull().default('[]'),
		recommendation: text('recommendation').notNull(),
		priorScore: integer('prior_score'),
		importedScore: integer('imported_score'),
		scoredAt: text('scored_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_match_assessments_job_time').on(t.userId, t.jobId, t.scoredAt),
		check('chk_match_total_score', sql`${t.totalScore} >= 0 AND ${t.totalScore} <= 100`)
	]
);

export const applications = sqliteTable(
	'applications',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		jobId: text('job_id').references(() => jobs.id, { onDelete: 'set null' }),
		legacyId: text('legacy_id'),
		attemptNumber: integer('attempt_number').notNull().default(1),
		isCurrentAttempt: integer('is_current_attempt', { mode: 'boolean' }).notNull().default(true),
		attemptReason: text('attempt_reason'),
		companyNameSnapshot: text('company_name_snapshot').notNull(),
		roleTitleSnapshot: text('role_title_snapshot').notNull(),
		countrySnapshot: text('country_snapshot'),
		locationSnapshot: text('location_snapshot'),
		workMode: text('work_mode').notNull().default('unknown'),
		jobType: text('job_type').notNull().default('full_time'),
		visaSponsorshipText: text('visa_sponsorship_text'),
		priorityTier: text('priority_tier').notNull().default('medium'),
		status: text('status').notNull().default('applied'),
		sourceName: text('source_name').notNull().default('direct'),
		applicationUrl: text('application_url'),
		appliedDate: text('applied_date'),
		applyDeadline: text('apply_deadline'),
		firstResponseAt: text('first_response_at'),
		lastContactAt: text('last_contact_at'),
		followUpOverrideDate: text('follow_up_override_date'),
		resumeVersion: text('resume_version'),
		salaryExpectationMin: integer('salary_expectation_min'),
		salaryExpectationMax: integer('salary_expectation_max'),
		salaryExpectationCurrency: text('salary_expectation_currency'),
		salaryExpectationPeriod: text('salary_expectation_period'),
		recruiterContactName: text('recruiter_contact_name'),
		gmailThreadId: text('gmail_thread_id'),
		lastEmailId: text('last_email_id'),
		syncUpdatedAt: text('sync_updated_at'),
		notes: text('notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_applications_user_status').on(t.userId, t.status),
		index('idx_applications_user_applied_date').on(t.userId, t.appliedDate),
		index('idx_applications_user_job').on(t.userId, t.jobId),
		uniqueIndex('uq_applications_user_legacy_id')
			.on(t.userId, t.legacyId)
			.where(sql`${t.legacyId} IS NOT NULL`),
		uniqueIndex('uq_applications_current_job')
			.on(t.userId, t.jobId)
			.where(sql`${t.jobId} IS NOT NULL AND ${t.isCurrentAttempt} = 1`),
		check(
			'chk_applications_status',
			sql`${t.status} IN ('saved', 'applied', 'screening', 'assessment', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn', 'closed')`
		),
		check('chk_applications_attempt_number', sql`${t.attemptNumber} >= 1`)
	]
);

export const applicationEvents = sqliteTable(
	'application_events',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		applicationId: text('application_id')
			.notNull()
			.references(() => applications.id, { onDelete: 'cascade' }),
		eventType: text('event_type').notNull(),
		happenedAt: text('happened_at').notNull(),
		sourceMessageId: text('source_message_id'),
		sourceType: text('source_type').notNull().default('manual'),
		actor: text('actor').notNull().default('owner'),
		priorStatus: text('prior_status'),
		newStatus: text('new_status'),
		metadataJson: text('metadata_json').notNull().default('{}'),
		note: text('note'),
		idempotencyKey: text('idempotency_key'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_app_events_app_time').on(t.userId, t.applicationId, t.happenedAt),
		uniqueIndex('uq_app_events_source_msg')
			.on(t.userId, t.sourceMessageId)
			.where(sql`${t.sourceMessageId} IS NOT NULL`),
		uniqueIndex('uq_app_events_idempotency')
			.on(t.userId, t.idempotencyKey)
			.where(sql`${t.idempotencyKey} IS NOT NULL`)
	]
);

export const interviews = sqliteTable(
	'interviews',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		applicationId: text('application_id')
			.notNull()
			.references(() => applications.id, { onDelete: 'cascade' }),
		roundLabel: text('round_label').notNull(),
		scheduledAtUtc: text('scheduled_at_utc').notNull(),
		endAtUtc: text('end_at_utc'),
		originalTimezone: text('original_timezone').notNull().default('Asia/Kolkata'),
		originalDateTimeText: text('original_date_time_text'),
		format: text('format').notNull().default('video'),
		status: text('status').notNull().default('scheduled'),
		interviewerName: text('interviewer_name'),
		interviewerRole: text('interviewer_role'),
		meetingUrl: text('meeting_url'),
		prepNotes: text('prep_notes'),
		feedbackNotes: text('feedback_notes'),
		resultDate: text('result_date'),
		nextStep: text('next_step'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_interviews_user_utc').on(t.userId, t.scheduledAtUtc),
		index('idx_interviews_app').on(t.userId, t.applicationId),
		check(
			'chk_interviews_status',
			sql`${t.status} IN ('scheduled', 'completed', 'cancelled', 'rescheduled', 'no_show')`
		)
	]
);

export const offers = sqliteTable(
	'offers',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		applicationId: text('application_id')
			.notNull()
			.references(() => applications.id, { onDelete: 'cascade' }),
		offerDate: text('offer_date').notNull(),
		decisionDeadline: text('decision_deadline'),
		currency: text('currency').notNull(),
		annualBase: integer('annual_base'),
		annualBonus: integer('annual_bonus'),
		otherCash: integer('other_cash'),
		equityText: text('equity_text'),
		benefitsText: text('benefits_text'),
		relocationSupport: text('relocation_support'),
		visaSupport: text('visa_support'),
		status: text('status').notNull().default('pending'),
		notes: text('notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_offers_app').on(t.userId, t.applicationId),
		check(
			'chk_offers_status',
			sql`${t.status} IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn')`
		)
	]
);

export const contacts = sqliteTable(
	'contacts',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		companyId: text('company_id').references(() => companies.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
		roleTitle: text('role_title'),
		contextText: text('context_text'),
		publicWorkEmail: text('public_work_email'),
		verifiedProfileUrl: text('verified_profile_url'),
		linkedInSearchUrl: text('linkedin_search_url'),
		sourceUrl: text('source_url'),
		confidence: text('confidence').notNull().default('unverified'),
		status: text('status').notNull().default('active'),
		isVerified: integer('is_verified', { mode: 'boolean' }).notNull().default(false),
		notes: text('notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_contacts_user_company').on(t.userId, t.companyId),
		index('idx_contacts_user_name').on(t.userId, t.name)
	]
);

export const contactInteractions = sqliteTable(
	'contact_interactions',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		contactId: text('contact_id')
			.notNull()
			.references(() => contacts.id, { onDelete: 'cascade' }),
		applicationId: text('application_id').references(() => applications.id, {
			onDelete: 'set null'
		}),
		jobId: text('job_id').references(() => jobs.id, { onDelete: 'set null' }),
		interactionType: text('interaction_type').notNull().default('draft_follow_up'),
		channel: text('channel').notNull().default('email'),
		happenedAt: text('happened_at').notNull().$defaultFn(nowIso),
		subjectSummary: text('subject_summary'),
		draftText: text('draft_text'),
		status: text('status').notNull().default('draft'),
		notes: text('notes'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [index('idx_contact_interactions_contact').on(t.userId, t.contactId, t.happenedAt)]
);

export const tasks = sqliteTable(
	'tasks',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull(),
		kind: text('kind').notNull().default('follow_up'),
		linkedEntityType: text('linked_entity_type'),
		linkedEntityId: text('linked_entity_id'),
		dueDate: text('due_date'),
		dueAtUtc: text('due_at_utc'),
		priority: integer('priority').notNull().default(2),
		reason: text('reason').notNull(),
		estimatedMinutes: integer('estimated_minutes').notNull().default(15),
		status: text('status').notNull().default('open'),
		completedAt: text('completed_at'),
		snoozedUntilDate: text('snoozed_until_date'),
		generatedBy: text('generated_by').notNull().default('owner'),
		sourceEvidence: text('source_evidence'),
		dedupKey: text('dedup_key'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_tasks_user_status_due').on(t.userId, t.status, t.dueDate),
		uniqueIndex('uq_tasks_user_dedup')
			.on(t.userId, t.dedupKey)
			.where(sql`${t.dedupKey} IS NOT NULL`),
		check('chk_tasks_status', sql`${t.status} IN ('open', 'done', 'snoozed', 'dismissed')`),
		check('chk_tasks_minutes', sql`${t.estimatedMinutes} >= 1 AND ${t.estimatedMinutes} <= 480`)
	]
);

export const dailyPlans = sqliteTable(
	'daily_plans',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		planDate: text('plan_date').notNull(),
		objective: text('objective').notNull(),
		taskIdsJson: text('task_ids_json').notNull().default('[]'),
		rationale: text('rationale').notNull(),
		authoredBy: text('authored_by').notNull().default('system'),
		reflectionNotes: text('reflection_notes'),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [uniqueIndex('uq_daily_plans_user_date').on(t.userId, t.planDate)]
);

export const careerEvidence = sqliteTable(
	'career_evidence',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		category: text('category').notNull().default('production'),
		title: text('title').notNull(),
		organizationOrProject: text('organization_or_project').notNull(),
		summary: text('summary').notNull(),
		impactMetrics: text('impact_metrics'),
		techStackJson: text('tech_stack_json').notNull().default('[]'),
		url: text('url'),
		proofStatus: text('proof_status').notNull().default('verified'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_career_evidence_user_cat').on(t.userId, t.category),
		check(
			'chk_career_evidence_cat',
			sql`${t.category} IN ('production', 'personal', 'certification', 'story')`
		)
	]
);

export const agencyReferences = sqliteTable(
	'agency_references',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		region: text('region').notNull().default('AE'),
		websiteUrl: text('website_url'),
		contactEmail: text('contact_email'),
		verificationStatus: text('verification_status').notNull().default('unverified_screenshot'),
		sourceNote: text('source_note'),
		notes: text('notes'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_agency_references_user').on(t.userId, t.region),
		check(
			'chk_agency_verification_status',
			sql`${t.verificationStatus} IN ('verified', 'unverified_screenshot', 'stale')`
		)
	]
);

export const searchStrategy = sqliteTable(
	'search_strategy',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		category: text('category').notNull(),
		title: text('title').notNull(),
		content: text('content').notNull(),
		priorityOrder: integer('priority_order').notNull().default(1),
		isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [uniqueIndex('uq_search_strategy_user_key').on(t.userId, t.key)]
);

export const researchRuns = sqliteTable(
	'research_runs',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		source: text('source').notNull(),
		querySummary: text('query_summary').notNull(),
		discoveredCount: integer('discovered_count').notNull().default(0),
		verifiedCount: integer('verified_count').notNull().default(0),
		archivedCount: integer('archived_count').notNull().default(0),
		status: text('status').notNull().default('completed'),
		startedAt: text('started_at').notNull().$defaultFn(nowIso),
		finishedAt: text('finished_at'),
		notes: text('notes')
	},
	(t) => [index('idx_research_runs_user').on(t.userId, t.startedAt)]
);

export const syncRuns = sqliteTable(
	'sync_runs',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		source: text('source').notNull(),
		status: text('status').notNull().default('running'),
		startedAt: text('started_at').notNull().$defaultFn(nowIso),
		finishedAt: text('finished_at'),
		recordsRead: integer('records_read').notNull().default(0),
		createdCount: integer('created_count').notNull().default(0),
		updatedCount: integer('updated_count').notNull().default(0),
		skippedCount: integer('skipped_count').notNull().default(0),
		reviewCount: integer('review_count').notNull().default(0),
		errorCount: integer('error_count').notNull().default(0),
		checkpointCursor: text('checkpoint_cursor'),
		summaryJson: text('summary_json').notNull().default('{}'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [index('idx_sync_runs_user_time').on(t.userId, t.startedAt)]
);

export const emailEvents = sqliteTable(
	'email_events',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		provider: text('provider').notNull().default('gmail'),
		accountKey: text('account_key').notNull().default('primary'),
		messageId: text('message_id').notNull(),
		threadId: text('thread_id'),
		happenedAt: text('happened_at').notNull(),
		senderMinimized: text('sender_minimized').notNull(),
		subjectMinimized: text('subject_minimized').notNull(),
		classification: text('classification').notNull(),
		sourceUrl: text('source_url'),
		linkedApplicationId: text('linked_application_id').references(() => applications.id, {
			onDelete: 'set null'
		}),
		reviewOutcome: text('review_outcome').notNull().default('review'),
		rawMetadataJson: text('raw_metadata_json').notNull().default('{}'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_email_events_provider_msg').on(t.userId, t.provider, t.accountKey, t.messageId),
		index('idx_email_events_user_time').on(t.userId, t.happenedAt),
		check(
			'chk_email_review_outcome',
			sql`${t.reviewOutcome} IN ('matched', 'review', 'ignored', 'linked')`
		)
	]
);

export const reviewQueue = sqliteTable(
	'review_queue',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		itemType: text('item_type').notNull(),
		entityId: text('entity_id'),
		payloadJson: text('payload_json').notNull(),
		reason: text('reason').notNull(),
		status: text('status').notNull().default('pending'),
		resolutionNote: text('resolution_note'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		resolvedAt: text('resolved_at')
	},
	(t) => [
		index('idx_review_queue_user_status').on(t.userId, t.status, t.createdAt),
		check('chk_review_queue_status', sql`${t.status} IN ('pending', 'resolved', 'dismissed')`)
	]
);

export const importRuns = sqliteTable(
	'import_runs',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		sourceName: text('source_name').notNull(),
		sourceFormat: text('source_format').notNull(),
		checksum: text('checksum').notNull(),
		status: text('status').notNull().default('dry_run'),
		dryRunReportJson: text('dry_run_report_json').notNull().default('{}'),
		backupExportId: text('backup_export_id'),
		totalRows: integer('total_rows').notNull().default(0),
		createdCount: integer('created_count').notNull().default(0),
		updatedCount: integer('updated_count').notNull().default(0),
		unchangedCount: integer('unchanged_count').notNull().default(0),
		conflictCount: integer('conflict_count').notNull().default(0),
		errorCount: integer('error_count').notNull().default(0),
		committedAt: text('committed_at'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [index('idx_import_runs_user').on(t.userId, t.createdAt)]
);

export const sourceRecordMappings = sqliteTable(
	'source_record_mappings',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		importRunId: text('import_run_id')
			.notNull()
			.references(() => importRuns.id, { onDelete: 'cascade' }),
		sourceSheet: text('source_sheet').notNull(),
		legacyId: text('legacy_id'),
		rowNumber: integer('row_number').notNull(),
		rowChecksum: text('row_checksum').notNull(),
		entityType: text('entity_type').notNull(),
		entityId: text('entity_id').notNull(),
		rawPayloadJson: text('raw_payload_json').notNull(),
		status: text('status').notNull().default('mapped'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_source_mapping_legacy')
			.on(t.userId, t.sourceSheet, t.legacyId)
			.where(sql`${t.legacyId} IS NOT NULL`),
		index('idx_source_mapping_run').on(t.userId, t.importRunId)
	]
);

export const apiCredentials = sqliteTable(
	'api_credentials',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		tokenPrefix: text('token_prefix').notNull(),
		tokenHash: text('token_hash').notNull(),
		scopesJson: text('scopes_json').notNull(),
		expiresAt: text('expires_at'),
		lastUsedAt: text('last_used_at'),
		revokedAt: text('revoked_at'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_api_credentials_hash').on(t.tokenHash),
		index('idx_api_credentials_user').on(t.userId, t.revokedAt)
	]
);

export const idempotencyKeys = sqliteTable(
	'idempotency_keys',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		routeKey: text('route_key').notNull(),
		idempotencyKey: text('idempotency_key').notNull(),
		requestHash: text('request_hash').notNull(),
		responseStatus: integer('response_status').notNull(),
		responseBodyJson: text('response_body_json').notNull(),
		expiresAt: text('expires_at').notNull(),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [uniqueIndex('uq_idempotency_user_route_key').on(t.userId, t.routeKey, t.idempotencyKey)]
);

export const previewBatches = sqliteTable(
	'preview_batches',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		kind: text('kind').notNull().default('jobs_upsert'),
		checksum: text('checksum').notNull(),
		itemsJson: text('items_json').notNull(),
		previewResultJson: text('preview_result_json').notNull(),
		expiresAt: text('expires_at').notNull(),
		committedAt: text('committed_at'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [index('idx_preview_batches_user').on(t.userId, t.expiresAt)]
);

export const auditLog = sqliteTable(
	'audit_log',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		actorType: text('actor_type').notNull(),
		actorId: text('actor_id').notNull(),
		action: text('action').notNull(),
		entityType: text('entity_type').notNull(),
		entityId: text('entity_id').notNull(),
		requestId: text('request_id').notNull(),
		sourceAttribution: text('source_attribution'),
		changedFieldsJson: text('changed_fields_json').notNull().default('[]'),
		beforeRedactedJson: text('before_redacted_json'),
		afterRedactedJson: text('after_redacted_json'),
		result: text('result').notNull().default('ok'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_audit_log_user_time').on(t.userId, t.createdAt),
		index('idx_audit_log_entity').on(t.userId, t.entityType, t.entityId),
		check('chk_audit_actor_type', sql`${t.actorType} IN ('owner', 'tris', 'cli', 'system')`),
		check('chk_audit_result', sql`${t.result} IN ('ok', 'conflict', 'rejected', 'error')`)
	]
);

export const rateLimitBuckets = sqliteTable('rate_limit_buckets', {
	key: text('key').primaryKey(),
	count: integer('count').notNull().default(0),
	resetAt: integer('reset_at').notNull()
});

export const prepCategories = sqliteTable(
	'prep_categories',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		slug: text('slug').notNull(),
		label: text('label').notNull(),
		defaultMinutes: integer('default_minutes').notNull().default(10),
		includeInDaily: integer('include_in_daily', { mode: 'boolean' }).notNull().default(true),
		sortOrder: integer('sort_order').notNull().default(50),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_prep_categories_user_slug').on(t.userId, t.slug),
		index('idx_prep_categories_user_sort').on(t.userId, t.sortOrder, t.label),
		check(
			'chk_prep_categories_minutes',
			sql`${t.defaultMinutes} >= 1 AND ${t.defaultMinutes} <= 180`
		)
	]
);

export const prepItems = sqliteTable(
	'prep_items',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		stableId: text('stable_id').notNull(),
		dayNumber: integer('day_number').notNull(),
		theme: text('theme').notNull(),
		category: text('category').notNull(),
		title: text('title').notNull(),
		prompt: text('prompt').notNull(),
		suggestedAnswer: text('suggested_answer'),
		followUp: text('follow_up'),
		examplesText: text('examples_text'),
		ruleText: text('rule_text'),
		completionGuidance: text('completion_guidance'),
		language: text('language'),
		estimatedMinutes: integer('estimated_minutes').notNull().default(10),
		contentVersion: integer('content_version').notNull().default(1),
		contentHash: text('content_hash').notNull(),
		isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
		archivedAt: text('archived_at'),
		needsReview: integer('needs_review', { mode: 'boolean' }).notNull().default(false),
		reviewDueDate: text('review_due_date'),
		lastAttemptedAt: text('last_attempted_at'),
		lastConfidence: integer('last_confidence'),
		lastResult: text('last_result'),
		evidenceId: text('evidence_id').references(() => careerEvidence.id, { onDelete: 'set null' }),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_prep_items_user_stable').on(t.userId, t.stableId),
		index('idx_prep_items_user_cat_day').on(t.userId, t.category, t.dayNumber),
		index('idx_prep_items_user_review').on(t.userId, t.needsReview, t.reviewDueDate),
		check(
			'chk_prep_items_category',
			sql`length(${t.category}) >= 2 AND length(${t.category}) <= 40`
		),
		check(
			'chk_prep_items_minutes',
			sql`${t.estimatedMinutes} >= 1 AND ${t.estimatedMinutes} <= 180`
		),
		check(
			'chk_prep_items_last_conf',
			sql`${t.lastConfidence} IS NULL OR (${t.lastConfidence} >= 1 AND ${t.lastConfidence} <= 5)`
		)
	]
);

export const prepItemVersions = sqliteTable(
	'prep_item_versions',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		prepItemId: text('prep_item_id')
			.notNull()
			.references(() => prepItems.id, { onDelete: 'cascade' }),
		versionNumber: integer('version_number').notNull(),
		contentHash: text('content_hash').notNull(),
		snapshotJson: text('snapshot_json').notNull(),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_prep_item_versions_item_ver').on(t.prepItemId, t.versionNumber),
		index('idx_prep_item_versions_user').on(t.userId, t.prepItemId)
	]
);

export const prepAssignments = sqliteTable(
	'prep_assignments',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		dailyPlanId: text('daily_plan_id')
			.notNull()
			.references(() => dailyPlans.id, { onDelete: 'cascade' }),
		planDate: text('plan_date').notNull(),
		slot: text('slot').notNull(),
		prepItemId: text('prep_item_id')
			.notNull()
			.references(() => prepItems.id, { onDelete: 'cascade' }),
		taskId: text('task_id')
			.notNull()
			.references(() => tasks.id, { onDelete: 'cascade' }),
		assignedBy: text('assigned_by').notNull().default('system'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_prep_assignments_plan_slot').on(t.userId, t.dailyPlanId, t.slot),
		uniqueIndex('uq_prep_assignments_date_slot').on(t.userId, t.planDate, t.slot),
		index('idx_prep_assignments_task').on(t.userId, t.taskId),
		index('idx_prep_assignments_item').on(t.userId, t.prepItemId),
		check('chk_prep_assignments_slot', sql`length(${t.slot}) >= 2 AND length(${t.slot}) <= 40`)
	]
);

export const prepAttempts = sqliteTable(
	'prep_attempts',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		prepItemId: text('prep_item_id')
			.notNull()
			.references(() => prepItems.id, { onDelete: 'cascade' }),
		prepAssignmentId: text('prep_assignment_id').references(() => prepAssignments.id, {
			onDelete: 'set null'
		}),
		contentVersion: integer('content_version').notNull(),
		practiceDate: text('practice_date').notNull(),
		responseText: text('response_text'),
		revealedAnswer: integer('revealed_answer', { mode: 'boolean' }).notNull().default(false),
		followUpNotes: text('follow_up_notes'),
		resultStatus: text('result_status').notNull().default('completed'),
		confidence: integer('confidence').notNull(),
		reviewDueDate: text('review_due_date'),
		evidenceId: text('evidence_id').references(() => careerEvidence.id, { onDelete: 'set null' }),
		evidenceNote: text('evidence_note'),
		minutesSpent: integer('minutes_spent'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_prep_attempts_user_item_time').on(t.userId, t.prepItemId, t.createdAt),
		index('idx_prep_attempts_user_date').on(t.userId, t.practiceDate),
		check('chk_prep_attempts_conf', sql`${t.confidence} >= 1 AND ${t.confidence} <= 5`),
		check(
			'chk_prep_attempts_result',
			sql`${t.resultStatus} IN ('strong', 'needs_review', 'completed', 'passed', 'partial', 'skipped')`
		)
	]
);

/* ------------------------------------------------------------------ */
/* Resume builder (ported from the SAF resume-builder reference;       */
/* Proofline conventions: ISO-text timestamps, *_json text columns,    */
/* optimistic-lock `version`, SHA-256 content hash for autosave dedup) */
/* ------------------------------------------------------------------ */

export const resumes = sqliteTable(
	'resumes',
	{
		id: idCol(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		title: text('title').notNull().default('Untitled resume'),
		company: text('company').notNull().default(''),
		tags: text('tags').notNull().default(''),
		contentJson: text('content_json').notNull(),
		styleJson: text('style_json').notNull(),
		contentHash: text('content_hash').notNull(),
		version: integer('version').notNull().default(1),
		createdAt: text('created_at').notNull().$defaultFn(nowIso),
		updatedAt: text('updated_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_resumes_user_updated').on(t.userId, t.updatedAt),
		index('idx_resumes_user_company').on(t.userId, t.company),
		check('chk_resumes_version', sql`${t.version} >= 1`)
	]
);

export const RESUME_VERSION_SOURCES = ['manual', 'restore', 'import'] as const;
export type ResumeVersionSource = (typeof RESUME_VERSION_SOURCES)[number];

export const resumeVersions = sqliteTable(
	'resume_versions',
	{
		id: idCol(),
		resumeId: text('resume_id')
			.notNull()
			.references(() => resumes.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		source: text('source').notNull(),
		label: text('label').notNull().default('Snapshot'),
		snapshotJson: text('snapshot_json').notNull(),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		index('idx_resume_versions_resume_created').on(t.resumeId, t.createdAt),
		index('idx_resume_versions_user_resume').on(t.userId, t.resumeId),
		check('chk_resume_versions_source', sql`${t.source} IN ('manual', 'restore', 'import')`)
	]
);

export const resumeShares = sqliteTable(
	'resume_shares',
	{
		id: idCol(),
		resumeId: text('resume_id')
			.notNull()
			.references(() => resumes.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tokenHash: text('token_hash').notNull(),
		label: text('label').notNull().default('Public link'),
		passwordHash: text('password_hash'),
		expiresAt: text('expires_at'),
		revokedAt: text('revoked_at'),
		viewCount: integer('view_count').notNull().default(0),
		lastViewedAt: text('last_viewed_at'),
		createdAt: text('created_at').notNull().$defaultFn(nowIso)
	},
	(t) => [
		uniqueIndex('uq_resume_shares_token_hash').on(t.tokenHash),
		index('idx_resume_shares_resume').on(t.resumeId),
		index('idx_resume_shares_user_resume').on(t.userId, t.resumeId)
	]
);
