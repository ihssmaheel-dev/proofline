import { eq } from 'drizzle-orm';
import type { DbClient } from './client';
import {
	agencyReferences,
	applicationEvents,
	applications,
	careerEvidence,
	contacts,
	emailEvents,
	interviews,
	jobs,
	offers,
	researchRuns,
	searchStrategy,
	syncRuns,
	tasks
} from './schema';
import { ensureOwnerUser } from '../auth/owner';
import { addDaysToIsoDate, formatDateInZone } from '../domain/dates';
import { createJob } from '../domain/jobs';
import { upsertCompany } from '../domain/companies';

/**
 * Populates a strictly FICTIONAL demo/staging dataset for development & verification.
 * Contains zero private spreadsheet data, real emails, or owner personal data.
 */
export async function seedFictionalWorkspace(
	db: DbClient,
	ownerConfig: { email: string; name: string }
) {
	const owner = await ensureOwnerUser(db, ownerConfig);
	const existingJobs = await db
		.select({ id: jobs.id })
		.from(jobs)
		.where(eq(jobs.userId, owner.id))
		.limit(1);

	if (existingJobs[0]) {
		return { seeded: false, userId: owner.id };
	}

	const actor = {
		userId: owner.id,
		actorType: 'system' as const,
		actorId: 'fictional_seed',
		requestId: crypto.randomUUID()
	};

	const today = formatDateInZone(new Date(), 'Asia/Kolkata');
	const daysAgo = (n: number) => addDaysToIsoDate(today, -n);
	const daysAhead = (n: number) => addDaysToIsoDate(today, n);

	const job1 = await createJob(db, actor, {
		companyName: 'Northstar FinTech',
		title: 'Full Stack TypeScript Engineer (Payments)',
		country: 'SG',
		city: 'Singapore',
		workMode: 'hybrid',
		experienceMinYears: 3,
		experienceMaxYears: 6,
		experienceText: '3–6 years production TypeScript and Node.js',
		salaryMin: 96000,
		salaryMax: 120000,
		salaryCurrency: 'SGD',
		salaryPeriod: 'year',
		salaryText: 'SGD 96k–120k / year',
		officialUrl: 'https://careers.example.test/northstar/req-sg-101',
		externalRequisitionId: 'REQ-SG-101',
		sourceName: 'official_careers',
		sourceStatus: 'active',
		opportunityStage: 'ready',
		postedAt: daysAgo(4),
		freshnessText: '4 days ago',
		checkedAt: new Date().toISOString(),
		visaCategory: 'explicit_role_sponsor',
		visaEvidence:
			'Official requisition states: "Employment Pass visa sponsorship and relocation provided."',
		visaVerifiedAt: new Date().toISOString(),
		technicalFitText: 'TypeScript, React, Next.js, Node.js, PostgreSQL, Redis, REST APIs',
		whyItFits:
			'Direct stack overlap across TypeScript, PostgreSQL, Redis queues, and API performance tuning.',
		gapsToConfirm: 'Confirm multi-currency ledger latency targets in technical screen.',
		bestEvidenceText:
			'Production NestJS + PostgreSQL reconciliation service reducing API p95 by 42%.',
		priorityTier: 'high',
		verificationTier: 'verified_official',
		manualNotes: 'Fictional demo role for Phase 1 review.'
	});

	const job2 = await createJob(db, actor, {
		companyName: 'Al Noor Cloud Logistics',
		title: 'Senior Backend / Full-Stack Node.js Developer',
		country: 'AE',
		city: 'Dubai',
		workMode: 'onsite',
		experienceMinYears: 3,
		experienceMaxYears: 5,
		experienceText: '3+ years Node.js, TypeScript, Redis, BullMQ',
		salaryText: 'AED 22k–28k / month',
		officialUrl: 'https://careers.example.test/alnoor/req-ae-204',
		externalRequisitionId: 'REQ-AE-204',
		sourceName: 'official_careers',
		sourceStatus: 'active',
		opportunityStage: 'ready',
		postedAt: daysAgo(6),
		freshnessText: '6 days ago',
		checkedAt: new Date().toISOString(),
		visaCategory: 'explicit_role_sponsor',
		visaEvidence: 'UAE residence employment visa + flight allowance documented on careers page.',
		visaVerifiedAt: new Date().toISOString(),
		technicalFitText: 'TypeScript, NestJS, PostgreSQL, Redis, BullMQ, LLM API routing',
		whyItFits: 'Exact NestJS + BullMQ + LLM workflow integration match in priority Dubai region.',
		gapsToConfirm: 'Clarify on-call rotation expectations.',
		bestEvidenceText: 'Built durable BullMQ worker pipeline + structured LLM extraction service.',
		priorityTier: 'high',
		verificationTier: 'verified_official'
	});

	const job3 = await createJob(db, actor, {
		companyName: 'Kestrel Robotics',
		title: 'Product Software Engineer (TypeScript & React)',
		country: 'DE',
		city: 'Berlin',
		workMode: 'hybrid',
		experienceMinYears: 3,
		experienceMaxYears: 5,
		officialUrl: 'https://careers.example.test/kestrel/req-de-309',
		externalRequisitionId: 'REQ-DE-309',
		sourceName: 'official_careers',
		opportunityStage: 'verify_first',
		postedAt: daysAgo(11),
		freshnessText: '11 days ago',
		visaCategory: 'unknown',
		visaEvidence: null,
		technicalFitText: 'TypeScript, React, Node.js, PostgreSQL, telemetry dashboards',
		whyItFits: 'Strong product UI + telemetry backend overlap; English-first engineering team.',
		gapsToConfirm:
			'Confirm EU Blue Card visa sponsorship support for this specific Berlin opening.',
		priorityTier: 'medium',
		verificationTier: 'verified_official'
	});

	const job4 = await createJob(db, actor, {
		companyName: 'Verve Commerce',
		title: 'Full Stack Engineer (Next.js & NestJS)',
		country: 'IN',
		city: 'Bengaluru',
		workMode: 'hybrid',
		experienceMinYears: 3,
		experienceMaxYears: 5,
		salaryText: 'INR 28–36 LPA',
		officialUrl: 'https://careers.example.test/verve/req-in-412',
		externalRequisitionId: 'REQ-IN-412',
		sourceName: 'official_careers',
		opportunityStage: 'ready',
		postedAt: daysAgo(3),
		freshnessText: '3 days ago',
		visaCategory: 'not_needed',
		visaEvidence: 'Bengaluru hybrid role within domestic eligibility.',
		technicalFitText: 'TypeScript, Next.js, NestJS, PostgreSQL, Redis',
		whyItFits: 'Zero visa friction, direct Bengaluru hybrid fit, core React/Next.js/NestJS match.',
		priorityTier: 'high',
		verificationTier: 'verified_official'
	});

	const job5 = await createJob(db, actor, {
		companyName: 'Harborline Systems',
		title: 'AI Integration Engineer (TypeScript / Node.js)',
		country: 'JP',
		city: 'Tokyo',
		workMode: 'hybrid',
		experienceMinYears: 3,
		experienceMaxYears: 6,
		officialUrl: 'https://careers.example.test/harborline/req-jp-518',
		externalRequisitionId: 'REQ-JP-518',
		sourceName: 'official_careers',
		opportunityStage: 'applied',
		postedAt: daysAgo(12),
		freshnessText: '12 days ago',
		visaCategory: 'explicit_role_sponsor',
		visaEvidence: 'Engineer Visa sponsorship stated for international applicants.',
		technicalFitText: 'TypeScript, Node.js, LLM APIs, PostgreSQL, REST',
		whyItFits: 'Production LLM tooling + English engineering culture.',
		priorityTier: 'high',
		verificationTier: 'verified_official'
	});

	await createJob(db, actor, {
		companyName: 'Boreal Metrics',
		title: 'Staff Frontend Architect',
		country: 'NL',
		city: 'Amsterdam',
		workMode: 'onsite',
		experienceMinYears: 8,
		officialUrl: 'https://careers.example.test/boreal/req-nl-699',
		sourceName: 'aggregator',
		sourceStatus: 'closed',
		opportunityStage: 'archived',
		postedAt: daysAgo(42),
		freshnessText: '42 days ago',
		visaCategory: 'not_offered',
		technicalFitText: 'React, TypeScript',
		verificationTier: 'unverified'
	});

	// Create sample applications, events, interviews, offer, contacts, tasks, evidence
	const app1Id = crypto.randomUUID();
	const app2Id = crypto.randomUUID();
	const app3Id = crypto.randomUUID();
	const nowIso = new Date().toISOString();

	if (job5?.job) {
		await db.insert(applications).values({
			id: app1Id,
			userId: owner.id,
			jobId: job5.job.id,
			attemptNumber: 1,
			isCurrentAttempt: true,
			companyNameSnapshot: 'Harborline Systems',
			roleTitleSnapshot: 'AI Integration Engineer (TypeScript / Node.js)',
			countrySnapshot: 'JP',
			locationSnapshot: 'Tokyo',
			workMode: 'hybrid',
			status: 'interview',
			sourceName: 'official_careers',
			applicationUrl: job5.job.officialUrl,
			appliedDate: daysAgo(9),
			firstResponseAt: daysAgo(5),
			lastContactAt: daysAgo(2),
			resumeVersion: 'v2026-fullstack-intl',
			notes: 'Technical architecture round scheduled in Asia/Tokyo timezone.',
			createdAt: nowIso,
			updatedAt: nowIso
		});

		await db.insert(applicationEvents).values([
			{
				userId: owner.id,
				applicationId: app1Id,
				eventType: 'submitted',
				happenedAt: `${daysAgo(9)}T09:30:00.000Z`,
				sourceType: 'manual',
				actor: 'owner',
				newStatus: 'applied',
				note: 'Submitted application directly on Harborline Systems portal.'
			},
			{
				userId: owner.id,
				applicationId: app1Id,
				eventType: 'status_screening',
				happenedAt: `${daysAgo(5)}T06:15:00.000Z`,
				sourceType: 'email',
				actor: 'tris',
				priorStatus: 'applied',
				newStatus: 'screening',
				note: 'Recruiter invited to 45-minute technical screen.'
			}
		]);

		const interviewId = crypto.randomUUID();
		await db.insert(interviews).values({
			id: interviewId,
			userId: owner.id,
			applicationId: app1Id,
			roundLabel: 'Technical Architecture & LLM Integration',
			scheduledAtUtc: new Date(Date.now() + 36 * 3600 * 1000).toISOString(),
			endAtUtc: new Date(Date.now() + 36 * 3600 * 1000 + 45 * 60_000).toISOString(),
			originalTimezone: 'Asia/Tokyo',
			originalDateTimeText: `${daysAhead(2)} 14:00 Asia/Tokyo`,
			format: 'video',
			status: 'scheduled',
			interviewerName: 'Kenji Sato',
			interviewerRole: 'Engineering Manager',
			meetingUrl: 'https://meet.example.test/harborline-tech',
			prepNotes: 'Review streaming tool-calling latency metrics and PostgreSQL connection pooling.'
		});

		await db.insert(tasks).values({
			userId: owner.id,
			title: 'Prepare: Harborline Systems — Technical Architecture',
			kind: 'interview_prep',
			linkedEntityType: 'interview',
			linkedEntityId: interviewId,
			dueDate: today,
			priority: 1,
			reason:
				'Upcoming interview in 36 hours; walk through production LLM orchestration trade-offs.',
			estimatedMinutes: 25,
			status: 'open',
			generatedBy: 'system',
			dedupKey: `interview_prep:${interviewId}`
		});
	}

	await db.insert(applications).values([
		{
			id: app2Id,
			userId: owner.id,
			jobId: null,
			companyNameSnapshot: 'Solstice Cloud',
			roleTitleSnapshot: 'Backend TypeScript Engineer',
			countrySnapshot: 'SG',
			locationSnapshot: 'Singapore',
			workMode: 'hybrid',
			status: 'applied',
			sourceName: 'official_careers',
			applicationUrl: 'https://careers.example.test/solstice/backend-ts',
			appliedDate: daysAgo(2),
			resumeVersion: 'v2026-fullstack-intl',
			notes: 'Submitted via company greenhouse board.'
		},
		{
			id: app3Id,
			userId: owner.id,
			jobId: null,
			companyNameSnapshot: 'DunePay Tech',
			roleTitleSnapshot: 'Full Stack Software Engineer',
			countrySnapshot: 'AE',
			locationSnapshot: 'Dubai',
			workMode: 'onsite',
			status: 'offer',
			sourceName: 'recruiter_referral',
			appliedDate: daysAgo(21),
			firstResponseAt: daysAgo(16),
			lastContactAt: daysAgo(1),
			resumeVersion: 'v2026-fullstack-intl',
			notes: 'Verbal and written offer under evaluation.'
		}
	]);

	await db.insert(offers).values({
		userId: owner.id,
		applicationId: app3Id,
		offerDate: daysAgo(1),
		decisionDeadline: daysAhead(10),
		currency: 'AED',
		annualBase: 288000,
		annualBonus: 24000,
		benefitsText: 'Health insurance + annual flight ticket',
		relocationSupport: '15 days hotel + flight ticket',
		visaSupport: 'UAE 2-year employment residence visa',
		status: 'pending',
		notes: 'Comparing against SG and JP pipelines.'
	});

	await db.insert(tasks).values({
		userId: owner.id,
		title: 'Follow up: Solstice Cloud (Backend TypeScript Engineer)',
		kind: 'follow_up',
		linkedEntityType: 'application',
		linkedEntityId: app2Id,
		dueDate: today,
		priority: 1,
		reason: '5-day follow-up window reached after portal submission.',
		estimatedMinutes: 10,
		status: 'open',
		generatedBy: 'system',
		dedupKey: `follow_up:${app2Id}`
	});

	if (job1?.company) {
		await db.insert(contacts).values([
			{
				userId: owner.id,
				companyId: job1.company.id,
				name: 'Mei Lin Tan',
				roleTitle: 'Senior Technical Recruiter',
				contextText: 'Handles Singapore APAC full-stack & payments hiring',
				publicWorkEmail: 'talent-sg@example.test',
				verifiedProfileUrl: 'https://profiles.example.test/mei-lin-tan',
				sourceUrl: 'https://careers.example.test/northstar/team',
				confidence: 'verified_public',
				isVerified: true,
				notes: 'Publicly listed hiring contact on Northstar careers page.'
			},
			{
				userId: owner.id,
				companyId: job3?.company?.id ?? null,
				name: 'Berlin Engineering Recruiting Desk',
				roleTitle: 'Talent Acquisition',
				contextText: 'Unverified generic search fallback only',
				linkedInSearchUrl: 'https://profiles.example.test/search?q=kestrel+berlin',
				confidence: 'unverified',
				isVerified: false
			}
		]);
	}

	await upsertCompany(db, actor, {
		name: 'Meridian AI',
		country: 'SA',
		city: 'Riyadh',
		industry: 'Enterprise AI Platforms',
		careersUrl: 'https://careers.example.test/meridian',
		researchStatus: 'target',
		interestLevel: 'high',
		sponsorTrackRecord: 'possible',
		source: 'watchlist'
	});

	await db.insert(agencyReferences).values([
		{
			userId: owner.id,
			name: 'Gulf Tech Talent Partners',
			region: 'AE',
			websiteUrl: 'https://agency.example.test/gulf-tech',
			contactEmail: 'careers@agency.example.test',
			verificationStatus: 'verified',
			sourceNote: 'Verified from official agency website directory.'
		},
		{
			userId: owner.id,
			name: 'Legacy Screenshot Agency Lead #1',
			region: 'AE',
			contactEmail: 'unverified-screenshot@example.test',
			verificationStatus: 'unverified_screenshot',
			sourceNote: 'Imported from legacy unverified screenshot reference; verify before outreach.'
		}
	]);

	await db.insert(careerEvidence).values([
		{
			userId: owner.id,
			category: 'production',
			title: 'Multi-tenant Node.js/NestJS API & Queue Reliability Upgrade',
			organizationOrProject: 'Production SaaS Platform',
			summary:
				'Migrated synchronous webhook processing to Redis/BullMQ workers with idempotency keys and PostgreSQL indexing.',
			impactMetrics: 'Reduced API p95 latency by 42% and eliminated duplicate job execution.',
			techStackJson: JSON.stringify(['TypeScript', 'NestJS', 'PostgreSQL', 'Redis', 'BullMQ']),
			proofStatus: 'verified'
		},
		{
			userId: owner.id,
			category: 'production',
			title: 'Structured LLM Integration Pipeline',
			organizationOrProject: 'Production AI Feature Team',
			summary:
				'Built schema-validated LLM extraction workflows with deterministic fallbacks, caching, and token telemetry.',
			impactMetrics: '99.2% schema parse pass rate across production payloads.',
			techStackJson: JSON.stringify(['TypeScript', 'Next.js', 'LLM APIs', 'Zod']),
			proofStatus: 'verified'
		},
		{
			userId: owner.id,
			category: 'personal',
			title: 'Proofline Open Architecture Blueprint',
			organizationOrProject: 'Personal Systems Project',
			summary:
				'SvelteKit 3 + Turso/libSQL single-owner operating system with OpenAPI 3.1 and OAuth 2.1 MCP Resource Server.',
			impactMetrics: '100% transaction-backed state transitions and audit trail.',
			techStackJson: JSON.stringify(['SvelteKit', 'TypeScript', 'Drizzle', 'libSQL']),
			proofStatus: 'verified'
		}
	]);

	await db.insert(searchStrategy).values([
		{
			userId: owner.id,
			key: 'target_regions',
			category: 'geography',
			title: 'Priority International & Domestic Regions',
			content:
				'Example target hubs across Singapore, UAE, EU visa sponsors, Japan, and remote-friendly domestic locations.',
			priorityOrder: 1
		},
		{
			userId: owner.id,
			key: 'core_role_band',
			category: 'seniority',
			title: 'Target Role & Experience Band',
			content:
				'Example mid-level full-stack stack: TypeScript, React/Next.js, Node.js/NestJS, PostgreSQL/Redis, and LLM workflow APIs.',
			priorityOrder: 2
		}
	]);

	await db.insert(researchRuns).values({
		userId: owner.id,
		source: 'official_career_portals',
		querySummary: 'SG / AE / DE / JP TypeScript + Node.js roles (fictional demo fixture)',
		discoveredCount: 6,
		verifiedCount: 4,
		archivedCount: 1,
		status: 'completed',
		startedAt: new Date(Date.now() - 3600_000).toISOString(),
		finishedAt: nowIso,
		notes: 'Fictional demo research run for verification.'
	});

	await db.insert(syncRuns).values({
		userId: owner.id,
		source: 'fictional_seed',
		status: 'completed',
		startedAt: nowIso,
		finishedAt: nowIso,
		recordsRead: 6,
		createdCount: 6,
		summaryJson: JSON.stringify({ note: 'Initial fictional staging seed' })
	});

	await db.insert(emailEvents).values({
		userId: owner.id,
		provider: 'gmail',
		accountKey: 'staging',
		messageId: 'demo-msg-harborline-screen-001',
		threadId: 'demo-thread-harborline-001',
		happenedAt: `${daysAgo(5)}T06:15:00.000Z`,
		senderMinimized: 'recruiting@example.test',
		subjectMinimized: 'Interview invitation: AI Integration Engineer',
		classification: 'interview_invite',
		linkedApplicationId: app1Id,
		reviewOutcome: 'linked'
	});

	return {
		seeded: true,
		userId: owner.id,
		sampleJobIds: [job1?.job.id, job2?.job.id, job3?.job.id, job4?.job.id, job5?.job.id]
	};
}
