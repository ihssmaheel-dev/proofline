import { and, asc, desc, eq, gte, inArray, like, or, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import type { DbClient } from '../db/client';
import {
	applications,
	companies,
	contacts,
	jobSources,
	jobs,
	matchAssessments,
	previewBatches,
	reviewQueue,
	type ActorType,
	type OpportunityStage,
	type VisaCategory
} from '../db/schema';
import { listAuditEntries, writeAuditLog } from '../audit/audit';
import { canonicalizeJobUrl } from '#lib/utils/url';
import { findOrCreateCompany } from './companies';
import { addDaysToIsoDate, formatDateInZone } from './dates';
import { DomainError } from './errors';
import { evaluateJobMatch } from './scoring';

export function normalizeRoleTitle(title: string): string {
	return title
		.toLowerCase()
		.replace(/\b(sr\.?|senior|jr\.?|junior|mid|staff|lead|i+|ii|iii)\b/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
		.replace(/\s+/g, ' ');
}

export interface JobListFilters {
	stage?: OpportunityStage | 'all';
	q?: string;
	country?: string;
	visa?: VisaCategory | 'all';
	recommendation?: string;
	freshness?: '14d' | '30d' | 'stale' | 'unknown' | 'all';
	source?: string;
	priority?: string;
	sort?: 'score_desc' | 'checked_desc' | 'posted_desc' | 'company_asc' | 'updated_desc';
	page?: number;
	limit?: number;
}

export async function listJobs(db: DbClient, userId: string, filters: JobListFilters = {}) {
	const limit = Math.min(100, Math.max(1, filters.limit ?? 25));
	const page = Math.max(1, filters.page ?? 1);
	const offset = (page - 1) * limit;

	const baseConditions = [eq(jobs.userId, userId)];

	if (filters.country && filters.country !== 'all') {
		baseConditions.push(eq(jobs.country, filters.country.toUpperCase()));
	}
	if (filters.visa && filters.visa !== 'all') {
		baseConditions.push(eq(jobs.visaCategory, filters.visa));
	}
	if (filters.recommendation && filters.recommendation !== 'all') {
		baseConditions.push(eq(jobs.recommendation, filters.recommendation));
	}
	if (filters.source && filters.source !== 'all') {
		baseConditions.push(eq(jobs.sourceName, filters.source));
	}
	if (filters.priority && filters.priority !== 'all') {
		baseConditions.push(eq(jobs.priorityTier, filters.priority));
	}

	const todayIst = formatDateInZone(new Date());
	if (filters.freshness === '14d') {
		baseConditions.push(gte(jobs.postedAt, addDaysToIsoDate(todayIst, -14)));
	} else if (filters.freshness === '30d') {
		baseConditions.push(gte(jobs.postedAt, addDaysToIsoDate(todayIst, -30)));
	} else if (filters.freshness === 'stale') {
		baseConditions.push(
			sql`${jobs.postedAt} IS NOT NULL AND ${jobs.postedAt} < ${addDaysToIsoDate(todayIst, -30)}`
		);
	} else if (filters.freshness === 'unknown') {
		baseConditions.push(sql`${jobs.postedAt} IS NULL`);
	}

	if (filters.q && filters.q.trim()) {
		const term = `%${filters.q.trim()}%`;
		baseConditions.push(
			or(
				like(jobs.title, term),
				like(companies.name, term),
				like(jobs.technicalFitText, term),
				like(jobs.city, term),
				like(jobs.whyItFits, term)
			)!
		);
	}

	// Stage counts across active non-stage filters
	const stageCountRows = await db
		.select({
			stage: jobs.opportunityStage,
			count: sql<number>`count(*)`
		})
		.from(jobs)
		.innerJoin(companies, eq(jobs.companyId, companies.id))
		.where(and(...baseConditions))
		.groupBy(jobs.opportunityStage);

	const stageCounts: Record<OpportunityStage | 'all', number> = {
		all: 0,
		ready: 0,
		verify_first: 0,
		saved: 0,
		applied: 0,
		archived: 0
	};
	for (const row of stageCountRows) {
		const st = row.stage as OpportunityStage;
		stageCounts[st] = Number(row.count);
		stageCounts.all += Number(row.count);
	}

	const listConditions = [...baseConditions];
	if (filters.stage && filters.stage !== 'all') {
		listConditions.push(eq(jobs.opportunityStage, filters.stage));
	}

	const orderExpr = (() => {
		switch (filters.sort) {
			case 'checked_desc':
				return [desc(jobs.checkedAt), desc(jobs.priorityScore)];
			case 'posted_desc':
				return [desc(jobs.postedAt), desc(jobs.priorityScore)];
			case 'company_asc':
				return [asc(companies.name), asc(jobs.title)];
			case 'updated_desc':
				return [desc(jobs.updatedAt)];
			case 'score_desc':
			default:
				return [desc(jobs.priorityScore), desc(jobs.updatedAt)];
		}
	})();

	const rows = await db
		.select({
			job: jobs,
			company: companies,
			linkedApplicationId: applications.id,
			linkedApplicationStatus: applications.status
		})
		.from(jobs)
		.innerJoin(companies, eq(jobs.companyId, companies.id))
		.leftJoin(
			applications,
			and(
				eq(applications.jobId, jobs.id),
				eq(applications.userId, userId),
				eq(applications.isCurrentAttempt, true)
			)
		)
		.where(and(...listConditions))
		.orderBy(...orderExpr)
		.limit(limit)
		.offset(offset);

	const totalMatching =
		filters.stage && filters.stage !== 'all' ? stageCounts[filters.stage] : stageCounts.all;

	return {
		items: rows.map((r) => ({
			...r.job,
			companyName: r.company.name,
			companyCountry: r.company.country,
			companyCareersUrl: r.company.careersUrl,
			linkedApplicationId: r.linkedApplicationId,
			linkedApplicationStatus: r.linkedApplicationStatus
		})),
		pagination: {
			page,
			limit,
			total: totalMatching,
			totalPages: Math.max(1, Math.ceil(totalMatching / limit))
		},
		stageCounts
	};
}

export async function getJobDetail(db: DbClient, userId: string, jobId: string) {
	const rows = await db
		.select({
			job: jobs,
			company: companies
		})
		.from(jobs)
		.innerJoin(companies, eq(jobs.companyId, companies.id))
		.where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)))
		.limit(1);

	const hit = rows[0];
	if (!hit) return null;

	const [sources, assessments, linkedApps, companyContacts, auditEntries] = await Promise.all([
		db
			.select()
			.from(jobSources)
			.where(and(eq(jobSources.userId, userId), eq(jobSources.jobId, jobId)))
			.orderBy(desc(jobSources.isPrimary), desc(jobSources.lastVerifiedAt)),
		db
			.select()
			.from(matchAssessments)
			.where(and(eq(matchAssessments.userId, userId), eq(matchAssessments.jobId, jobId)))
			.orderBy(desc(matchAssessments.scoredAt))
			.limit(5),
		db
			.select()
			.from(applications)
			.where(and(eq(applications.userId, userId), eq(applications.jobId, jobId)))
			.orderBy(desc(applications.attemptNumber)),
		db
			.select()
			.from(contacts)
			.where(and(eq(contacts.userId, userId), eq(contacts.companyId, hit.company.id)))
			.orderBy(desc(contacts.isVerified), asc(contacts.name)),
		listAuditEntries(db, userId, { entityType: 'job', entityId: jobId, limit: 25 })
	]);

	return {
		job: hit.job,
		company: hit.company,
		sources,
		latestAssessment: assessments[0] ?? null,
		assessments,
		applications: linkedApps,
		currentApplication: linkedApps.find((a) => a.isCurrentAttempt) ?? null,
		contacts: companyContacts,
		auditEntries
	};
}

export async function createJob(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		companyName: string;
		title: string;
		country: string;
		city?: string | null;
		workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
		employmentType?: string;
		experienceMinYears?: number | null;
		experienceMaxYears?: number | null;
		experienceText?: string | null;
		salaryMin?: number | null;
		salaryMax?: number | null;
		salaryCurrency?: string | null;
		salaryPeriod?: 'year' | 'month' | 'hour' | null;
		salaryText?: string | null;
		officialUrl?: string | null;
		externalRequisitionId?: string | null;
		sourceName?: string;
		sourceStatus?: string;
		opportunityStage?: OpportunityStage;
		postedAt?: string | null;
		freshnessText?: string | null;
		checkedAt?: string | null;
		closingAt?: string | null;
		visaCategory?: VisaCategory;
		visaEvidence?: string | null;
		visaVerifiedAt?: string | null;
		technicalFitText?: string | null;
		whyItFits?: string | null;
		gapsToConfirm?: string | null;
		bestEvidenceText?: string | null;
		priorityTier?: string;
		verificationTier?: string;
		manualNotes?: string | null;
		legacyId?: string | null;
	}
) {
	const canonicalUrl = canonicalizeJobUrl(input.officialUrl ?? null);
	if (canonicalUrl) {
		const dup = await db
			.select({ id: jobs.id })
			.from(jobs)
			.where(and(eq(jobs.userId, actor.userId), eq(jobs.canonicalUrl, canonicalUrl)))
			.limit(1);
		if (dup[0]) {
			throw new DomainError('CONFLICT', 'A role with this canonical official URL already exists.', {
				existingId: dup[0].id
			});
		}
	}

	const company = await findOrCreateCompany(db, actor.userId, {
		name: input.companyName,
		country: input.country.toUpperCase(),
		city: input.city ?? null,
		source: input.sourceName ?? 'manual'
	});

	const visaCategory = input.visaCategory ?? 'unknown';
	const sourceStatus = input.sourceStatus ?? 'active';
	const verificationTier = input.verificationTier ?? 'unverified';
	const assessment = evaluateJobMatch({
		title: input.title,
		country: input.country,
		city: input.city,
		workMode: input.workMode,
		experienceMinYears: input.experienceMinYears,
		experienceMaxYears: input.experienceMaxYears,
		visaCategory,
		visaEvidence: input.visaEvidence,
		sourceStatus,
		verificationTier,
		officialUrl: input.officialUrl,
		postedAt: input.postedAt,
		checkedAt: input.checkedAt,
		technicalFitText: input.technicalFitText,
		whyItFits: input.whyItFits
	});

	let stage: OpportunityStage = input.opportunityStage ?? 'verify_first';
	if (assessment.recommendation === 'archived') {
		stage = 'archived';
	} else if (
		!input.opportunityStage &&
		(assessment.recommendation === 'apply_first' || assessment.recommendation === 'apply_next')
	) {
		stage = 'ready';
	}

	const jobId = crypto.randomUUID();
	const now = new Date().toISOString();

	await db.transaction(async (tx) => {
		await tx.insert(jobs).values({
			id: jobId,
			userId: actor.userId,
			companyId: company.id,
			legacyId: input.legacyId ?? null,
			title: input.title.trim(),
			normalizedTitle: normalizeRoleTitle(input.title),
			country: input.country.trim().toUpperCase(),
			city: input.city ?? null,
			workMode: input.workMode ?? 'unknown',
			employmentType: input.employmentType ?? 'full_time',
			experienceMinYears: input.experienceMinYears ?? null,
			experienceMaxYears: input.experienceMaxYears ?? null,
			experienceText: input.experienceText ?? null,
			salaryMin: input.salaryMin ?? null,
			salaryMax: input.salaryMax ?? null,
			salaryCurrency: input.salaryCurrency ?? null,
			salaryPeriod: input.salaryPeriod ?? null,
			salaryText: input.salaryText ?? null,
			officialUrl: input.officialUrl ?? null,
			canonicalUrl,
			externalRequisitionId: input.externalRequisitionId ?? null,
			sourceName: input.sourceName ?? 'manual',
			sourceStatus,
			opportunityStage: stage,
			postedAt: input.postedAt ?? null,
			freshnessText: input.freshnessText ?? null,
			checkedAt: input.checkedAt ?? now,
			closingAt: input.closingAt ?? null,
			visaCategory,
			visaEvidence: input.visaEvidence ?? null,
			visaVerifiedAt: input.visaVerifiedAt ?? null,
			technicalFitText: input.technicalFitText ?? null,
			whyItFits: input.whyItFits ?? assessment.reasons.join(' '),
			gapsToConfirm: input.gapsToConfirm ?? assessment.gaps.join(' '),
			bestEvidenceText: input.bestEvidenceText ?? null,
			priorityTier:
				input.priorityTier ??
				(assessment.totalScore >= 75 ? 'high' : assessment.totalScore >= 55 ? 'medium' : 'low'),
			priorityScore: assessment.totalScore,
			recommendation: assessment.recommendation,
			verificationTier,
			manualNotes: input.manualNotes ?? null,
			createdAt: now,
			updatedAt: now
		});

		if (input.officialUrl) {
			await tx.insert(jobSources).values({
				userId: actor.userId,
				jobId,
				provider: input.sourceName ?? 'manual',
				sourceUrl: input.officialUrl,
				canonicalUrl,
				externalId: input.externalRequisitionId ?? null,
				postedAt: input.postedAt ?? null,
				freshnessText: input.freshnessText ?? null,
				researchedAt: now,
				lastVerifiedAt: input.checkedAt ?? now,
				verificationTier,
				isPrimary: true,
				createdAt: now,
				updatedAt: now
			});
		}

		await tx.insert(matchAssessments).values({
			userId: actor.userId,
			jobId,
			rubricVersion: assessment.rubricVersion,
			totalScore: assessment.totalScore,
			componentScoresJson: JSON.stringify(assessment.components),
			criteriaJson: JSON.stringify({ hardGates: assessment.hardGatesTriggered }),
			reasonsJson: JSON.stringify(assessment.reasons),
			gapsJson: JSON.stringify(assessment.gaps),
			evidenceJson: JSON.stringify(input.visaEvidence ? [input.visaEvidence] : []),
			recommendation: assessment.recommendation,
			scoredAt: now
		});

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'job.create',
			entityType: 'job',
			entityId: jobId,
			requestId: actor.requestId,
			sourceAttribution: input.sourceName ?? 'manual',
			after: {
				title: input.title,
				company: company.name,
				score: assessment.totalScore,
				stage
			}
		});
	});

	return getJobDetail(db, actor.userId, jobId);
}

export async function updateJob(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	jobId: string,
	patch: Record<string, unknown> & { expectedVersion?: number }
) {
	const existingRows = await db
		.select()
		.from(jobs)
		.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)))
		.limit(1);
	const existing = existingRows[0];
	if (!existing) {
		throw new DomainError('NOT_FOUND', 'Opportunity not found.');
	}

	if (patch.expectedVersion !== undefined && patch.expectedVersion !== existing.version) {
		throw new DomainError(
			'CONFLICT',
			`Job version conflict: expected ${patch.expectedVersion}, current ${existing.version}`
		);
	}

	const nextTitle = typeof patch.title === 'string' ? patch.title.trim() : existing.title;
	const nextCountry =
		typeof patch.country === 'string' ? patch.country.trim().toUpperCase() : existing.country;
	const nextOfficialUrl =
		patch.officialUrl !== undefined ? (patch.officialUrl as string | null) : existing.officialUrl;
	const nextCanonical = canonicalizeJobUrl(nextOfficialUrl);

	if (nextCanonical && nextCanonical !== existing.canonicalUrl) {
		const conflict = await db
			.select({ id: jobs.id })
			.from(jobs)
			.where(and(eq(jobs.userId, actor.userId), eq(jobs.canonicalUrl, nextCanonical)))
			.limit(1);
		if (conflict[0] && conflict[0].id !== jobId) {
			throw new DomainError('CONFLICT', 'Another opportunity already uses this official URL.');
		}
	}

	const nextVisa =
		(patch.visaCategory as VisaCategory | undefined) ?? (existing.visaCategory as VisaCategory);
	const nextSourceStatus = (patch.sourceStatus as string | undefined) ?? existing.sourceStatus;
	const nextVerificationTier =
		(patch.verificationTier as string | undefined) ?? existing.verificationTier;
	const nextCity = patch.city !== undefined ? (patch.city as string | null) : existing.city;
	const nextWorkMode = (patch.workMode as string | undefined) ?? existing.workMode;
	const nextPostedAt =
		patch.postedAt !== undefined ? (patch.postedAt as string | null) : existing.postedAt;
	const nextExpMin =
		patch.experienceMinYears !== undefined
			? (patch.experienceMinYears as number | null)
			: existing.experienceMinYears;
	const nextExpMax =
		patch.experienceMaxYears !== undefined
			? (patch.experienceMaxYears as number | null)
			: existing.experienceMaxYears;

	const linkedApp = await db
		.select({ id: applications.id })
		.from(applications)
		.where(
			and(
				eq(applications.userId, actor.userId),
				eq(applications.jobId, jobId),
				eq(applications.isCurrentAttempt, true)
			)
		)
		.limit(1);

	const assessment = evaluateJobMatch({
		title: nextTitle,
		country: nextCountry,
		city: nextCity,
		workMode: nextWorkMode,
		experienceMinYears: nextExpMin,
		experienceMaxYears: nextExpMax,
		visaCategory: nextVisa,
		visaEvidence:
			patch.visaEvidence !== undefined
				? (patch.visaEvidence as string | null)
				: existing.visaEvidence,
		sourceStatus: nextSourceStatus,
		verificationTier: nextVerificationTier,
		officialUrl: nextOfficialUrl,
		postedAt: nextPostedAt,
		checkedAt:
			patch.checkedAt !== undefined ? (patch.checkedAt as string | null) : existing.checkedAt,
		technicalFitText:
			patch.technicalFitText !== undefined
				? (patch.technicalFitText as string | null)
				: existing.technicalFitText,
		whyItFits:
			patch.whyItFits !== undefined ? (patch.whyItFits as string | null) : existing.whyItFits,
		hasActiveApplication: Boolean(linkedApp[0])
	});

	const now = new Date().toISOString();
	// Automated actors (Tris/CLI) never overwrite owner's manualNotes
	const nextManualNotes =
		actor.actorType === 'owner' && patch.manualNotes !== undefined
			? (patch.manualNotes as string | null)
			: existing.manualNotes;

	let nextStage: OpportunityStage =
		(patch.opportunityStage as OpportunityStage | undefined) ??
		(existing.opportunityStage as OpportunityStage);
	if (!patch.opportunityStage) {
		if (assessment.recommendation === 'archived' && existing.opportunityStage !== 'applied') {
			nextStage = 'archived';
		} else if (
			existing.opportunityStage === 'verify_first' &&
			(assessment.recommendation === 'apply_first' || assessment.recommendation === 'apply_next')
		) {
			nextStage = 'ready';
		}
	}

	await db.transaction(async (tx) => {
		await tx
			.update(jobs)
			.set({
				title: nextTitle,
				normalizedTitle: normalizeRoleTitle(nextTitle),
				country: nextCountry,
				city: nextCity,
				workMode: nextWorkMode,
				experienceMinYears: nextExpMin,
				experienceMaxYears: nextExpMax,
				experienceText:
					patch.experienceText !== undefined
						? (patch.experienceText as string | null)
						: existing.experienceText,
				salaryMin:
					patch.salaryMin !== undefined ? (patch.salaryMin as number | null) : existing.salaryMin,
				salaryMax:
					patch.salaryMax !== undefined ? (patch.salaryMax as number | null) : existing.salaryMax,
				salaryCurrency:
					patch.salaryCurrency !== undefined
						? (patch.salaryCurrency as string | null)
						: existing.salaryCurrency,
				salaryPeriod:
					patch.salaryPeriod !== undefined
						? (patch.salaryPeriod as string | null)
						: existing.salaryPeriod,
				salaryText:
					patch.salaryText !== undefined
						? (patch.salaryText as string | null)
						: existing.salaryText,
				officialUrl: nextOfficialUrl,
				canonicalUrl: nextCanonical,
				externalRequisitionId:
					patch.externalRequisitionId !== undefined
						? (patch.externalRequisitionId as string | null)
						: existing.externalRequisitionId,
				sourceStatus: nextSourceStatus,
				opportunityStage: nextStage,
				archiveReason:
					patch.archiveReason !== undefined
						? (patch.archiveReason as string | null)
						: existing.archiveReason,
				postedAt: nextPostedAt,
				freshnessText:
					patch.freshnessText !== undefined
						? (patch.freshnessText as string | null)
						: existing.freshnessText,
				checkedAt:
					patch.checkedAt !== undefined ? (patch.checkedAt as string | null) : existing.checkedAt,
				closingAt:
					patch.closingAt !== undefined ? (patch.closingAt as string | null) : existing.closingAt,
				visaCategory: nextVisa,
				visaEvidence:
					patch.visaEvidence !== undefined
						? (patch.visaEvidence as string | null)
						: existing.visaEvidence,
				visaVerifiedAt:
					patch.visaVerifiedAt !== undefined
						? (patch.visaVerifiedAt as string | null)
						: existing.visaVerifiedAt,
				technicalFitText:
					patch.technicalFitText !== undefined
						? (patch.technicalFitText as string | null)
						: existing.technicalFitText,
				whyItFits:
					patch.whyItFits !== undefined ? (patch.whyItFits as string | null) : existing.whyItFits,
				gapsToConfirm:
					patch.gapsToConfirm !== undefined
						? (patch.gapsToConfirm as string | null)
						: existing.gapsToConfirm,
				bestEvidenceText:
					patch.bestEvidenceText !== undefined
						? (patch.bestEvidenceText as string | null)
						: existing.bestEvidenceText,
				priorityTier:
					patch.priorityTier !== undefined ? (patch.priorityTier as string) : existing.priorityTier,
				priorScore: existing.priorityScore,
				priorityScore: assessment.totalScore,
				recommendation: assessment.recommendation,
				verificationTier: nextVerificationTier,
				manualNotes: nextManualNotes,
				version: existing.version + 1,
				updatedAt: now
			})
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)));

		await tx.insert(matchAssessments).values({
			userId: actor.userId,
			jobId,
			rubricVersion: assessment.rubricVersion,
			totalScore: assessment.totalScore,
			componentScoresJson: JSON.stringify(assessment.components),
			criteriaJson: JSON.stringify({ hardGates: assessment.hardGatesTriggered }),
			reasonsJson: JSON.stringify(assessment.reasons),
			gapsJson: JSON.stringify(assessment.gaps),
			evidenceJson: JSON.stringify([]),
			recommendation: assessment.recommendation,
			priorScore: existing.priorityScore,
			importedScore: existing.importedScore,
			scoredAt: now
		});

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'job.update',
			entityType: 'job',
			entityId: jobId,
			requestId: actor.requestId,
			changedFields: Object.keys(patch).filter((k) => k !== 'expectedVersion'),
			before: {
				version: existing.version,
				stage: existing.opportunityStage,
				score: existing.priorityScore
			},
			after: { version: existing.version + 1, stage: nextStage, score: assessment.totalScore }
		});
	});

	return getJobDetail(db, actor.userId, jobId);
}

export async function archiveJob(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	jobId: string,
	input: { reason: string; verifiedAt?: string | null; expectedVersion?: number }
) {
	const existing = (
		await db
			.select()
			.from(jobs)
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Opportunity not found.');
	if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
		throw new DomainError('CONFLICT', 'Job version conflict during archive.');
	}

	const now = new Date().toISOString();
	await db.transaction(async (tx) => {
		await tx
			.update(jobs)
			.set({
				opportunityStage: 'archived',
				archiveReason: input.reason,
				recommendation: 'archived',
				checkedAt: input.verifiedAt ?? now,
				version: existing.version + 1,
				updatedAt: now
			})
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)));

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'job.archive',
			entityType: 'job',
			entityId: jobId,
			requestId: actor.requestId,
			before: { stage: existing.opportunityStage },
			after: { stage: 'archived', reason: input.reason }
		});
	});

	return getJobDetail(db, actor.userId, jobId);
}

export async function restoreJob(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	jobId: string,
	targetStage: OpportunityStage = 'verify_first'
) {
	const existing = (
		await db
			.select()
			.from(jobs)
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Opportunity not found.');

	const assessment = evaluateJobMatch({
		title: existing.title,
		country: existing.country,
		city: existing.city,
		workMode: existing.workMode,
		experienceMinYears: existing.experienceMinYears,
		experienceMaxYears: existing.experienceMaxYears,
		visaCategory: existing.visaCategory as VisaCategory,
		visaEvidence: existing.visaEvidence,
		sourceStatus: existing.sourceStatus === 'closed' ? 'active' : existing.sourceStatus,
		verificationTier: existing.verificationTier,
		officialUrl: existing.officialUrl,
		postedAt: existing.postedAt,
		checkedAt: existing.checkedAt,
		technicalFitText: existing.technicalFitText,
		whyItFits: existing.whyItFits
	});

	const safeStage = targetStage === 'archived' ? 'verify_first' : targetStage;
	const now = new Date().toISOString();
	await db.transaction(async (tx) => {
		await tx
			.update(jobs)
			.set({
				opportunityStage: safeStage,
				archiveReason: null,
				sourceStatus: existing.sourceStatus === 'closed' ? 'active' : existing.sourceStatus,
				recommendation:
					assessment.recommendation === 'archived' ? 'recheck' : assessment.recommendation,
				version: existing.version + 1,
				updatedAt: now
			})
			.where(and(eq(jobs.id, jobId), eq(jobs.userId, actor.userId)));

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'job.restore',
			entityType: 'job',
			entityId: jobId,
			requestId: actor.requestId,
			before: { stage: existing.opportunityStage },
			after: { stage: safeStage }
		});
	});

	return getJobDetail(db, actor.userId, jobId);
}

export async function bulkUpdateJobStage(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	jobIds: string[],
	targetStage: 'saved' | 'archived' | 'verify_first' | 'ready',
	reason?: string
) {
	if (jobIds.length === 0) return { updated: 0 };
	const now = new Date().toISOString();
	const rows = await db
		.select()
		.from(jobs)
		.where(and(eq(jobs.userId, actor.userId), inArray(jobs.id, jobIds)));

	await db.transaction(async (tx) => {
		for (const row of rows) {
			await tx
				.update(jobs)
				.set({
					opportunityStage: targetStage,
					archiveReason:
						targetStage === 'archived' ? (reason ?? 'Bulk archived by owner') : row.archiveReason,
					version: row.version + 1,
					updatedAt: now
				})
				.where(and(eq(jobs.id, row.id), eq(jobs.userId, actor.userId)));

			await writeAuditLog(tx as unknown as DbClient, {
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				action: `job.bulk_${targetStage}`,
				entityType: 'job',
				entityId: row.id,
				requestId: actor.requestId,
				before: { stage: row.opportunityStage },
				after: { stage: targetStage }
			});
		}
	});

	return { updated: rows.length };
}

export interface UpsertBatchItem {
	externalId?: string | null;
	legacyId?: string | null;
	company: string;
	role: string;
	country: string;
	location?: string | null;
	workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
	sourceUrl?: string | null;
	sourceProvider?: string;
	postedAt?: string | null;
	freshnessText?: string | null;
	verification?: {
		state: 'verified_official' | 'verified_secondary' | 'unverified';
		checkedAt?: string | null;
		limitation?: string | null;
	};
	visa?: {
		status: VisaCategory;
		evidence?: string | null;
	};
	experienceMinYears?: number | null;
	experienceMaxYears?: number | null;
	experienceText?: string | null;
	salaryText?: string | null;
	whyItFits?: string | null;
	gapsToConfirm?: string | null;
	bestEvidenceText?: string | null;
	notes?: string | null;
}

export async function previewJobUpsertBatch(
	db: DbClient,
	userId: string,
	items: UpsertBatchItem[]
) {
	const existingJobs = await db
		.select({
			job: jobs,
			companyName: companies.name
		})
		.from(jobs)
		.innerJoin(companies, eq(jobs.companyId, companies.id))
		.where(eq(jobs.userId, userId));

	const byLegacy = new Map<string, (typeof existingJobs)[number]>();
	const byCanonical = new Map<string, (typeof existingJobs)[number]>();
	const byExternalId = new Map<string, (typeof existingJobs)[number]>();
	const byCompanyRole = new Map<string, (typeof existingJobs)[number]>();

	for (const entry of existingJobs) {
		if (entry.job.legacyId) byLegacy.set(entry.job.legacyId, entry);
		if (entry.job.canonicalUrl) byCanonical.set(entry.job.canonicalUrl, entry);
		if (entry.job.externalRequisitionId) {
			byExternalId.set(entry.job.externalRequisitionId, entry);
		}
		const fuzzyKey = `${entry.companyName.toLowerCase()}::${entry.job.normalizedTitle}`;
		byCompanyRole.set(fuzzyKey, entry);
	}

	const rows = items.map((item, idx) => {
		const canonicalUrl = canonicalizeJobUrl(item.sourceUrl ?? null);
		const warnings: string[] = [];
		const conflicts: string[] = [];
		let operation: 'create' | 'update' | 'conflict' = 'create';
		let existingId: string | null = null;

		const exactMatch =
			(item.legacyId ? byLegacy.get(item.legacyId) : undefined) ??
			(item.externalId ? byExternalId.get(item.externalId) : undefined) ??
			(canonicalUrl ? byCanonical.get(canonicalUrl) : undefined);

		if (exactMatch) {
			operation = 'update';
			existingId = exactMatch.job.id;
			if (exactMatch.job.manualNotes && item.notes && exactMatch.job.manualNotes !== item.notes) {
				warnings.push('Existing owner manualNotes will be preserved.');
			}
		} else {
			const fuzzyKey = `${item.company.trim().toLowerCase()}::${normalizeRoleTitle(item.role)}`;
			const fuzzyMatch = byCompanyRole.get(fuzzyKey);
			if (fuzzyMatch) {
				operation = 'conflict';
				existingId = fuzzyMatch.job.id;
				conflicts.push(
					`Possible duplicate of existing role "${fuzzyMatch.job.title}" at ${fuzzyMatch.companyName} (${fuzzyMatch.job.id}); queued for manual duplicate review instead of silent merge.`
				);
			}
		}

		if (!item.sourceUrl) {
			warnings.push('Missing official source URL; verification tier remains unverified.');
		}
		if (!item.visa || item.visa.status === 'unknown') {
			warnings.push('Visa status is unknown; will route to Verify first unless domestic.');
		}

		return {
			index: idx,
			operation,
			existingId,
			candidateId: item.externalId ?? item.legacyId ?? `row-${idx + 1}`,
			company: item.company,
			role: item.role,
			warnings,
			conflicts
		};
	});

	const counts = {
		total: rows.length,
		create: rows.filter((r) => r.operation === 'create').length,
		update: rows.filter((r) => r.operation === 'update').length,
		conflict: rows.filter((r) => r.operation === 'conflict').length
	};

	const canonicalPayload = JSON.stringify(items);
	const checksum = crypto.createHash('sha256').update(canonicalPayload).digest('hex');
	const previewId = crypto.randomUUID();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();

	await db.insert(previewBatches).values({
		id: previewId,
		userId,
		kind: 'jobs_upsert',
		checksum,
		itemsJson: canonicalPayload,
		previewResultJson: JSON.stringify({ rows, counts }),
		expiresAt,
		createdAt: now.toISOString()
	});

	return {
		previewId,
		checksum,
		expiresAt,
		rows,
		counts
	};
}

export async function commitJobUpsertBatch(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: { previewId: string; checksum: string }
) {
	const batchRows = await db
		.select()
		.from(previewBatches)
		.where(and(eq(previewBatches.id, input.previewId), eq(previewBatches.userId, actor.userId)))
		.limit(1);

	const batch = batchRows[0];
	if (!batch) {
		throw new DomainError('NOT_FOUND', 'Preview batch not found.');
	}
	if (batch.checksum !== input.checksum) {
		throw new DomainError('CONFLICT', 'Preview checksum mismatch; regenerate preview.');
	}
	if (batch.expiresAt <= new Date().toISOString()) {
		throw new DomainError('CONFLICT', 'Preview batch has expired; regenerate preview.');
	}
	if (batch.committedAt) {
		return {
			alreadyCommitted: true,
			previewId: batch.id,
			committedAt: batch.committedAt,
			preview: JSON.parse(batch.previewResultJson) as unknown
		};
	}

	const items = JSON.parse(batch.itemsJson) as UpsertBatchItem[];
	const preview = JSON.parse(batch.previewResultJson) as {
		rows: Array<{
			index: number;
			operation: 'create' | 'update' | 'conflict';
			existingId: string | null;
			conflicts: string[];
		}>;
	};

	const outcomes: Array<{
		index: number;
		operation: 'created' | 'updated' | 'queued_for_review';
		jobId: string | null;
		reviewId?: string;
	}> = [];

	for (const rowMeta of preview.rows) {
		const item = items[rowMeta.index];
		if (!item) continue;

		if (rowMeta.operation === 'conflict') {
			const reviewId = crypto.randomUUID();
			await db.insert(reviewQueue).values({
				id: reviewId,
				userId: actor.userId,
				itemType: 'duplicate_job_candidate',
				entityId: rowMeta.existingId,
				payloadJson: JSON.stringify(item),
				reason: rowMeta.conflicts.join(' '),
				status: 'pending'
			});
			outcomes.push({
				index: rowMeta.index,
				operation: 'queued_for_review',
				jobId: rowMeta.existingId,
				reviewId
			});
			continue;
		}

		if (rowMeta.operation === 'update' && rowMeta.existingId) {
			const updated = await updateJob(db, actor, rowMeta.existingId, {
				title: item.role,
				country: item.country,
				city: item.location ?? undefined,
				workMode: item.workMode ?? undefined,
				officialUrl: item.sourceUrl ?? undefined,
				externalRequisitionId: item.externalId ?? undefined,
				postedAt: item.postedAt ?? undefined,
				freshnessText: item.freshnessText ?? undefined,
				checkedAt: item.verification?.checkedAt ?? new Date().toISOString(),
				verificationTier: item.verification?.state ?? undefined,
				visaCategory: item.visa?.status ?? undefined,
				visaEvidence: item.visa?.evidence ?? undefined,
				experienceMinYears: item.experienceMinYears ?? undefined,
				experienceMaxYears: item.experienceMaxYears ?? undefined,
				experienceText: item.experienceText ?? undefined,
				salaryText: item.salaryText ?? undefined,
				whyItFits: item.whyItFits ?? undefined,
				gapsToConfirm: item.gapsToConfirm ?? undefined,
				bestEvidenceText: item.bestEvidenceText ?? undefined
			});
			outcomes.push({
				index: rowMeta.index,
				operation: 'updated',
				jobId: updated?.job.id ?? rowMeta.existingId
			});
			continue;
		}

		const created = await createJob(db, actor, {
			companyName: item.company,
			title: item.role,
			country: item.country,
			city: item.location ?? null,
			workMode: item.workMode ?? 'unknown',
			officialUrl: item.sourceUrl ?? null,
			externalRequisitionId: item.externalId ?? null,
			legacyId: item.legacyId ?? null,
			sourceName: item.sourceProvider ?? 'tris_research',
			postedAt: item.postedAt ?? null,
			freshnessText: item.freshnessText ?? null,
			checkedAt: item.verification?.checkedAt ?? new Date().toISOString(),
			verificationTier: item.verification?.state ?? 'unverified',
			visaCategory: item.visa?.status ?? 'unknown',
			visaEvidence: item.visa?.evidence ?? null,
			experienceMinYears: item.experienceMinYears ?? null,
			experienceMaxYears: item.experienceMaxYears ?? null,
			experienceText: item.experienceText ?? null,
			salaryText: item.salaryText ?? null,
			whyItFits: item.whyItFits ?? null,
			gapsToConfirm: item.gapsToConfirm ?? null,
			bestEvidenceText: item.bestEvidenceText ?? null,
			manualNotes: actor.actorType === 'owner' ? (item.notes ?? null) : null
		});
		outcomes.push({
			index: rowMeta.index,
			operation: 'created',
			jobId: created?.job.id ?? null
		});
	}

	const committedAt = new Date().toISOString();
	await db.update(previewBatches).set({ committedAt }).where(eq(previewBatches.id, batch.id));

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'job.upsert_batch_commit',
		entityType: 'preview_batch',
		entityId: batch.id,
		requestId: actor.requestId,
		after: { outcomesCount: outcomes.length }
	});

	return {
		alreadyCommitted: false,
		previewId: batch.id,
		committedAt,
		outcomes
	};
}
