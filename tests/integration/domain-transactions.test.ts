import { describe, expect, it, beforeEach } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { eq } from 'drizzle-orm';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { ensureOwnerUser } from '../../src/lib/server/auth/owner';
import { applications, tasks, emailEvents, reviewQueue } from '../../src/lib/server/db/schema';
import {
	commitJobUpsertBatch,
	createJob,
	getJobDetail,
	previewJobUpsertBatch,
	updateJob
} from '../../src/lib/server/domain/jobs';
import {
	getApplicationDetail,
	markJobAsApplied,
	updateApplicationStatus
} from '../../src/lib/server/domain/applications';
import { createInterview } from '../../src/lib/server/domain/interviews';
import { createOffer, updateOffer } from '../../src/lib/server/domain/offers';
import {
	createContactInteraction,
	updateContactInteractionStatus,
	upsertContact
} from '../../src/lib/server/domain/contacts';
import {
	createTask,
	ensureDeterministicDailyPlan,
	updateTask,
	upsertDailyPlan
} from '../../src/lib/server/domain/tasks';
import { upsertEmailEventsBatch } from '../../src/lib/server/domain/insights';
import { DomainError } from '../../src/lib/server/domain/errors';

let db: DbClient;
let actor: { userId: string; actorType: 'owner' | 'tris'; actorId: string; requestId: string };

beforeEach(async () => {
	db = createDbClient({ url: ':memory:' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	const owner = await ensureOwnerUser(db, {
		email: 'test.owner@example.test',
		name: 'Test Owner'
	});
	actor = {
		userId: owner.id,
		actorType: 'owner',
		actorId: owner.id,
		requestId: crypto.randomUUID()
	};
});

describe('Domain transactions & concurrency safeguards', () => {
	it('markJobAsApplied is atomic and idempotent on repeated calls', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Example Systems',
			title: 'Full Stack TypeScript Engineer',
			country: 'SG',
			city: 'Singapore',
			workMode: 'hybrid',
			officialUrl: 'https://careers.example.test/sg/ts-01',
			visaCategory: 'explicit_role_sponsor',
			verificationTier: 'verified_official',
			postedAt: '2026-12-29',
			technicalFitText: 'TypeScript, Node.js, PostgreSQL'
		});

		const jobId = created!.job.id;

		const first = await markJobAsApplied(db, actor, jobId, {
			actuallySubmitted: true,
			appliedDate: '2026-12-31',
			followUpDays: 5
		});
		expect(first.alreadyApplied).toBe(false);
		expect(first.applicationId).toBeTruthy();

		// Duplicate click / retry returns the exact same application without duplicating
		const second = await markJobAsApplied(db, actor, jobId, {
			actuallySubmitted: true,
			appliedDate: '2026-12-31'
		});
		expect(second.alreadyApplied).toBe(true);
		expect(second.applicationId).toBe(first.applicationId);

		const allApps = await db.select().from(applications).where(eq(applications.jobId, jobId));
		expect(allApps).toHaveLength(1);

		const jobAfter = await getJobDetail(db, actor.userId, jobId);
		expect(jobAfter?.job.opportunityStage).toBe('applied');
		expect(jobAfter?.job.recommendation).toBe('applied_linked');

		const followUpTasks = await db
			.select()
			.from(tasks)
			.where(eq(tasks.linkedEntityId, first.applicationId));
		expect(followUpTasks).toHaveLength(1);
		expect(followUpTasks[0].dueDate).toBe('2027-01-05');
	});

	it('rejects stale expectedVersion with 409 CONFLICT and preserves owner manualNotes against Tris updates', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Cloud Harbor',
			title: 'Backend Engineer',
			country: 'AE',
			officialUrl: 'https://careers.example.test/ae/be-01',
			manualNotes: 'Owner private note: contact hiring manager after holidays'
		});
		const jobId = created!.job.id;

		// Tris updates visa info -> must NOT overwrite owner manualNotes
		const trisActor = { ...actor, actorType: 'tris' as const, actorId: 'cred:tris-1' };
		const updated = await updateJob(db, trisActor, jobId, {
			visaCategory: 'explicit_role_sponsor',
			visaEvidence: 'Verified on portal',
			manualNotes: 'Attempted overwrite by assistant',
			expectedVersion: 1
		});
		expect(updated?.job.version).toBe(2);
		expect(updated?.job.manualNotes).toBe(
			'Owner private note: contact hiring manager after holidays'
		);

		// Stale expectedVersion=1 now fails with CONFLICT
		await expect(
			updateJob(db, actor, jobId, {
				priorityTier: 'high',
				expectedVersion: 1
			})
		).rejects.toMatchObject({
			code: 'CONFLICT',
			status: 409
		});
	});

	it('suppresses open follow-up tasks when application enters terminal status while preserving history', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Delta Labs',
			title: 'Node.js Developer',
			country: 'SG',
			officialUrl: 'https://careers.example.test/delta/node'
		});
		const applied = await markJobAsApplied(db, actor, created!.job.id, {
			actuallySubmitted: true,
			appliedDate: '2026-12-20'
		});

		const updated = await updateApplicationStatus(db, actor, applied.applicationId, {
			status: 'rejected',
			evidence: 'Employer sent formal rejection email.',
			expectedVersion: 1
		});
		expect(updated?.application.status).toBe('rejected');
		expect(updated?.events.length).toBeGreaterThanOrEqual(2);

		const openFollowUps = await db
			.select()
			.from(tasks)
			.where(eq(tasks.linkedEntityId, applied.applicationId));
		expect(openFollowUps[0].status).toBe('dismissed');

		// Invalid transition from terminal rejected -> offer must fail validation
		await expect(
			updateApplicationStatus(db, actor, applied.applicationId, {
				status: 'offer',
				evidence: 'Invalid transition test'
			})
		).rejects.toBeInstanceOf(DomainError);
	});

	it('stores UTC interview timestamps cleanly alongside original timezone', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Kestrel Berlin',
			title: 'Full Stack Engineer',
			country: 'DE',
			officialUrl: 'https://careers.example.test/kestrel/fs'
		});
		const applied = await markJobAsApplied(db, actor, created!.job.id, {
			actuallySubmitted: true,
			appliedDate: '2026-12-29'
		});

		const iv = await createInterview(db, actor, applied.applicationId, {
			roundLabel: 'System Design',
			scheduledDate: '2026-07-15',
			scheduledTime: '14:00',
			originalTimezone: 'Europe/Berlin',
			durationMinutes: 60,
			format: 'video'
		});

		expect(iv.scheduledAtUtc).toBe('2026-07-15T12:00:00.000Z');
		expect(iv.endAtUtc).toBe('2026-07-15T13:00:00.000Z');
		const appDetail = await getApplicationDetail(db, actor.userId, applied.applicationId);
		expect(appDetail?.application.status).toBe('interview');
	});

	it('previewJobUpsertBatch flags fuzzy duplicates for review instead of silently merging', async () => {
		await createJob(db, actor, {
			companyName: 'Meridian AI',
			title: 'Full Stack Engineer',
			country: 'SA',
			officialUrl: 'https://careers.example.test/meridian/req-1'
		});

		const preview = await previewJobUpsertBatch(db, actor.userId, [
			{
				externalId: 'req-different-board-99',
				company: 'Meridian AI',
				role: 'Senior Full Stack Engineer',
				country: 'SA',
				sourceUrl: 'https://board.example.test/meridian/99'
			},
			{
				externalId: 'req-brand-new-02',
				company: 'Brand New Co',
				role: 'Backend TypeScript Developer',
				country: 'SG',
				sourceUrl: 'https://careers.example.test/brandnew/02'
			}
		]);

		expect(preview.counts.conflict).toBe(1);
		expect(preview.counts.create).toBe(1);

		const commit = await commitJobUpsertBatch(db, actor, {
			previewId: preview.previewId,
			checksum: preview.checksum
		});
		expect(commit.alreadyCommitted).toBe(false);

		const queued = await db.select().from(reviewQueue);
		expect(queued).toHaveLength(1);
		expect(queued[0].itemType).toBe('duplicate_job_candidate');
	});

	it('deduplicates repeated email events and queues unlinked ambiguous events', async () => {
		const res1 = await upsertEmailEventsBatch(db, actor, [
			{
				provider: 'gmail',
				accountKey: 'primary',
				messageId: 'msg-1001',
				happenedAt: '2026-12-31T08:00:00.000Z',
				senderMinimized: 'jobs@example.test',
				subjectMinimized: 'Thanks for applying',
				classification: 'ambiguous'
			}
		]);
		expect(res1.inserted).toBe(1);
		expect(res1.queuedForReview).toBe(1);

		const res2 = await upsertEmailEventsBatch(db, actor, [
			{
				provider: 'gmail',
				accountKey: 'primary',
				messageId: 'msg-1001',
				happenedAt: '2026-12-31T08:00:00.000Z',
				senderMinimized: 'jobs@example.test',
				subjectMinimized: 'Thanks for applying',
				classification: 'ambiguous'
			}
		]);
		expect(res2.inserted).toBe(0);
		expect(res2.deduplicated).toBe(1);

		const stored = await db.select().from(emailEvents);
		expect(stored).toHaveLength(1);
	});

	it('promotes verify_first job to ready when verified official source and visa sponsor are confirmed', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Beacon AI',
			title: 'Full Stack TypeScript Engineer',
			country: 'SG',
			officialUrl: 'https://careers.example.test/beacon/ts',
			visaCategory: 'unknown',
			verificationTier: 'unverified',
			postedAt: '2026-12-29',
			technicalFitText: 'TypeScript, React, Node.js, PostgreSQL'
		});
		expect(created?.job.opportunityStage).toBe('verify_first');

		const updated = await updateJob(db, actor, created!.job.id, {
			visaCategory: 'explicit_role_sponsor',
			visaEvidence: 'EP sponsorship confirmed on official portal',
			verificationTier: 'verified_official',
			expectedVersion: 1
		});
		expect(updated?.job.opportunityStage).toBe('ready');
		expect(updated?.job.recommendation).toBe('apply_first');
	});

	it('syncs application status to accepted and dismisses follow-ups when an offer is accepted', async () => {
		const created = await createJob(db, actor, {
			companyName: 'Summit Systems',
			title: 'Node.js Engineer',
			country: 'SG',
			officialUrl: 'https://careers.example.test/summit/node'
		});
		const applied = await markJobAsApplied(db, actor, created!.job.id, {
			actuallySubmitted: true,
			appliedDate: '2026-12-20'
		});

		const offer = await createOffer(db, actor, applied.applicationId, {
			offerDate: '2026-12-30',
			currency: 'SGD',
			annualBase: 120000,
			status: 'pending'
		});
		expect(offer.status).toBe('pending');

		await updateOffer(db, actor, offer.id, {
			status: 'accepted',
			expectedVersion: 1
		});

		const appAfter = await getApplicationDetail(db, actor.userId, applied.applicationId);
		expect(appAfter?.application.status).toBe('accepted');
		const followUps = await db
			.select()
			.from(tasks)
			.where(eq(tasks.linkedEntityId, applied.applicationId));
		expect(followUps[0].status).toBe('dismissed');
	});

	it('blocks assistant actors from approving or marking outreach drafts sent', async () => {
		const { contact } = await upsertContact(db, actor, {
			companyName: 'Horizon Labs',
			name: 'Alex Tan',
			publicWorkEmail: 'alex@example.test',
			isVerified: true
		});
		const draft = await createContactInteraction(db, actor, {
			contactId: contact.id,
			subjectSummary: 'Follow-up',
			draftText: 'Checking in on my application.'
		});

		const trisActor = { ...actor, actorType: 'tris' as const, actorId: 'cred:tris-1' };
		await expect(
			updateContactInteractionStatus(db, trisActor, draft.id, 'sent_manually')
		).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });

		const approved = await updateContactInteractionStatus(db, actor, draft.id, 'approved_by_owner');
		expect(approved.status).toBe('approved_by_owner');
	});

	it('validates task link ownership, deduplicates concurrent tasks, and enforces daily plan versions & preservation', async () => {
		const foreignId = crypto.randomUUID();
		await expect(
			createTask(db, actor, {
				title: 'Foreign job check',
				kind: 'apply',
				linkedEntityType: 'job',
				linkedEntityId: foreignId,
				reason: 'Should fail cleanly'
			})
		).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

		// Concurrent createTask with same dedupKey returns single deduplicated record
		const [t1, t2] = await Promise.all([
			createTask(db, actor, {
				title: 'Follow up Harborline',
				kind: 'follow_up',
				reason: 'Concurrent test',
				dedupKey: 'follow_up:concurrent-1'
			}),
			createTask(db, actor, {
				title: 'Follow up Harborline',
				kind: 'follow_up',
				reason: 'Concurrent test',
				dedupKey: 'follow_up:concurrent-1'
			})
		]);
		expect(t1.id).toBe(t2.id);
		expect(await db.select().from(tasks)).toHaveLength(1);

		const ownerTask = await createTask(db, actor, {
			title: 'Owner completed move',
			kind: 'custom',
			reason: 'Keep completed task in plan'
		});
		await updateTask(db, actor, ownerTask.id, { status: 'done', expectedVersion: 1 });

		const extraTask = await createTask(db, actor, {
			title: 'Secondary research move',
			kind: 'research',
			reason: 'Replaceable task'
		});

		const createdPlan = await upsertDailyPlan(db, actor, {
			planDate: '2027-01-01',
			objective: 'Initial plan',
			taskIds: [ownerTask.id],
			rationale: 'Initial baseline',
			reflectionNotes: 'Owner reflection notes stay intact',
			operationId: 'op-plan-create-1'
		});
		expect(createdPlan.version).toBe(1);

		// Idempotent replay returns identical plan
		const replayedPlan = await upsertDailyPlan(db, actor, {
			planDate: '2027-01-01',
			objective: 'Initial plan',
			taskIds: [ownerTask.id],
			rationale: 'Initial baseline',
			reflectionNotes: 'Owner reflection notes stay intact',
			operationId: 'op-plan-create-1'
		});
		expect(replayedPlan.id).toBe(createdPlan.id);
		expect(replayedPlan.version).toBe(1);

		// Missing or stale expectedVersion rejected
		await expect(
			upsertDailyPlan(db, actor, {
				planDate: '2027-01-01',
				objective: 'Stale overwrite',
				taskIds: [extraTask.id],
				rationale: 'No version'
			})
		).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

		// Foreign/missing taskIds rejected
		await expect(
			upsertDailyPlan(db, actor, {
				planDate: '2027-01-01',
				objective: 'Foreign task',
				taskIds: [crypto.randomUUID()],
				rationale: 'Invalid task ref',
				expectedVersion: 1
			})
		).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });

		// Tris update preserves reflection notes and owner completed task
		const trisActor = { ...actor, actorType: 'tris' as const, actorId: 'cred:tris-1' };
		const updatedPlan = await upsertDailyPlan(db, trisActor, {
			planDate: '2027-01-01',
			objective: 'Tris updated plan',
			taskIds: [extraTask.id],
			rationale: 'Refocused slots',
			reflectionNotes: null,
			expectedVersion: 1
		});
		expect(updatedPlan.version).toBe(2);
		expect(updatedPlan.reflectionNotes).toBe('Owner reflection notes stay intact');
		const mergedIds = JSON.parse(updatedPlan.taskIdsJson) as string[];
		expect(mergedIds).toContain(extraTask.id);
		expect(mergedIds).toContain(ownerTask.id);

		// Concurrent deterministic plan calls yield single plan without error
		const [p1, p2] = await Promise.all([
			ensureDeterministicDailyPlan(db, actor.userId),
			ensureDeterministicDailyPlan(db, actor.userId)
		]);
		expect(p1.plan.id).toBe(p2.plan.id);

		// Concurrent conflicting upsertDailyPlan updates against the same version: one wins, one gets 409 CONFLICT
		const raceResults = await Promise.allSettled([
			upsertDailyPlan(db, actor, {
				planDate: '2027-01-01',
				objective: 'Race A',
				taskIds: [extraTask.id],
				rationale: 'Race test A',
				expectedVersion: 2
			}),
			upsertDailyPlan(db, actor, {
				planDate: '2027-01-01',
				objective: 'Race B',
				taskIds: [extraTask.id],
				rationale: 'Race test B',
				expectedVersion: 2
			})
		]);
		const fulfilled = raceResults.filter((r) => r.status === 'fulfilled');
		const rejected = raceResults.filter((r) => r.status === 'rejected');
		expect(fulfilled).toHaveLength(1);
		expect(rejected).toHaveLength(1);
	});

	it('plans 4 daily preparation slots within shared budget, keeps urgent interviews, bounds backlog, and enforces owner-only completion', async () => {
		const {
			previewPreparationImport,
			commitPreparationImport,
			recordPrepAttempt,
			setPrepItemArchived,
			getPreparationItemDetail
		} = await import('../../src/lib/server/domain/preparation');
		const { getTodayOverview } = await import('../../src/lib/server/domain/overview');

		// 1. Commit a fictional 1-day 4-slot prep bank
		const preview = await previewPreparationImport(db, actor, {
			sourceName: 'fictional-day1.json',
			bank: {
				schemaVersion: 1,
				days: [
					{
						day: 1,
						theme: 'Distributed Systems',
						interview: [
							{
								id: 'HR-PLAN-01',
								category: 'behavioral',
								question: 'Tell me about resolving an ambiguous engineering trade-off.',
								suggestedAnswer: 'Aligned stakeholders around error budgets.',
								followUp: 'How did you measure impact?'
							},
							{
								id: 'TECH-PLAN-01',
								category: 'technical',
								question: 'Explain idempotency keys in webhook handlers.',
								suggestedAnswer: 'Store key + payload hash with unique constraint.',
								followUp: 'What happens on payload mismatch?'
							}
						],
						english: {
							id: 'EN-PLAN-01',
							minutes: 8,
							task: 'Explain system resilience in 90 seconds.',
							completion: 'Deliver two clean transitions without fillers.'
						},
						coding: {
							id: 'CODE-PLAN-01',
							minutes: 15,
							language: 'TypeScript',
							prompt: 'Build an LRU cache get/put structure.',
							examples: 'cap=2, put(1,1), put(2,2), get(1)->1',
							rule: 'O(1) operations using Map insertion ordering.'
						}
					}
				]
			}
		});
		await commitPreparationImport(db, actor, {
			previewId: preview.previewId,
			checksum: preview.checksum,
			backupConfirmed: true,
			operationId: 'op-plan-bank-1'
		});

		// 2. Add a stale skipped-day overdue task AND an urgent scheduled interview prep task
		await createTask(db, actor, {
			title: 'Very old skipped follow-up',
			kind: 'follow_up',
			dueDate: '2025-11-01',
			priority: 3,
			reason: 'Old backlog test',
			estimatedMinutes: 15
		});
		const createdJob = await createJob(db, actor, {
			companyName: 'Helios Tech',
			title: 'Senior Full Stack Engineer',
			country: 'SG',
			officialUrl: 'https://careers.example.test/helios/fs',
			visaCategory: 'explicit_role_sponsor',
			verificationTier: 'verified_official',
			postedAt: '2026-12-30',
			technicalFitText: 'TypeScript, Node.js, PostgreSQL'
		});
		const applied = await markJobAsApplied(db, actor, createdJob!.job.id, {
			actuallySubmitted: true,
			appliedDate: '2026-12-28'
		});
		const iv = await createInterview(db, actor, applied.applicationId, {
			roundLabel: 'Technical Loop',
			scheduledDate: '2027-06-10',
			scheduledTime: '10:00',
			originalTimezone: 'Asia/Singapore',
			durationMinutes: 45,
			format: 'video'
		});

		// 3. Run deterministic planner + read-only overview
		const planResult = await ensureDeterministicDailyPlan(db, actor.userId);
		const overview = await getTodayOverview(db, actor.userId);

		// Exactly 4 preparation slots assigned; generic practice placeholder omitted
		expect(overview.preparation.assignments).toHaveLength(4);
		expect(overview.todayTasks.some((t) => t.title.includes('PostgreSQL query tuning'))).toBe(
			false
		);

		// Urgent interview prep task is never hidden
		expect(
			overview.todayTasks.some(
				(t) => t.linkedEntityType === 'interview' && t.linkedEntityId === iv.id
			)
		).toBe(true);

		// Stale skipped-day task stays out of todayTasks and is counted in overdueBacklogCount
		expect(overview.todayTasks.some((t) => t.title === 'Very old skipped follow-up')).toBe(false);
		expect(overview.overdueBacklogCount).toBe(1);

		// No duplicate task IDs in plan or overview
		const ids = overview.todayTasks.map((t) => t.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(planResult.plan.id).toBe(overview.dailyPlan?.id);

		// 4. Tris cannot complete owner practice attempts
		const trisActor = { ...actor, actorType: 'tris' as const, actorId: 'cred:tris-prep' };
		await expect(
			recordPrepAttempt(db, trisActor, {
				prepItemId: 'CODE-PLAN-01',
				responseText: 'Tris trying to mark done',
				revealedAnswer: true,
				confidence: 5,
				resultStatus: 'completed',
				markTaskDone: true
			})
		).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });

		// Owner completes low-confidence attempt -> flags short-interval review, then archives item keeping history
		const slotAssignment = overview.preparation.assignments.find(
			(a) => a.item.stableId === 'CODE-PLAN-01'
		);
		const attempt = await recordPrepAttempt(db, actor, {
			prepItemId: 'CODE-PLAN-01',
			prepAssignmentId: slotAssignment?.id ?? null,
			responseText: 'Outlined Map insertion order solution manually.',
			revealedAnswer: true,
			followUpNotes: 'Re-check capacity=0 boundary case.',
			resultStatus: 'needs_review',
			confidence: 2,
			minutesSpent: 15,
			markTaskDone: true
		});
		expect(attempt.confidence).toBe(2);
		expect(attempt.resultStatus).toBe('needs_review');

		await setPrepItemArchived(db, actor, 'CODE-PLAN-01', true);
		const archivedDetail = await getPreparationItemDetail(db, actor.userId, 'CODE-PLAN-01');
		expect(archivedDetail?.item.isArchived).toBe(true);
		expect(archivedDetail?.attempts).toHaveLength(1);
		expect(archivedDetail?.attempts[0].id).toBe(attempt.id);

		// 5. Custom daily prep categories, custom Q&A creation, and 1-click toggle read
		const {
			createPrepCategory,
			createPrepItem,
			listPrepCategories,
			togglePrepItemRead,
			getPracticeSummary
		} = await import('../../src/lib/server/domain/preparation');

		const customCat = await createPrepCategory(db, actor, {
			label: 'System Design',
			defaultMinutes: 12,
			includeInDaily: true
		});
		expect(customCat.slug).toBe('system_design');

		const allCats = await listPrepCategories(db, actor.userId);
		expect(allCats.some((c) => c.slug === 'system_design' && c.label === 'System Design')).toBe(
			true
		);

		const customItem = await createPrepItem(db, actor, {
			category: 'system_design',
			prompt: 'How do you shard a multi-tenant ledger cleanly?',
			suggestedAnswer: 'Partition by tenant key with bounded monotonic sequence per shard.',
			assignToday: true
		});
		expect(customItem.category).toBe('system_design');

		await togglePrepItemRead(db, actor, { prepItemId: customItem.id, read: true });
		const summary = await getPracticeSummary(db, actor.userId, '30d');
		expect(summary.byCategory.system_design.practiced).toBe(1);

		await togglePrepItemRead(db, actor, { prepItemId: customItem.id, read: false });
		const unreadDetail = await getPreparationItemDetail(db, actor.userId, customItem.id);
		expect(unreadDetail?.item.lastAttemptedAt).toBeNull();
	});

	it('separates active vs archived country counts, un-capped upcoming interviews, excludes saved drafts from funnel, and aligns 6-week prep history', async () => {
		const { getTodayOverview } = await import('../../src/lib/server/domain/overview');
		const { getInsightsDashboard } = await import('../../src/lib/server/domain/insights');
		const { createPrepItem, getPracticeSummary, recordPrepAttempt } =
			await import('../../src/lib/server/domain/preparation');
		const { addDaysToIsoDate, formatDateInZone } =
			await import('../../src/lib/server/domain/dates');
		const {
			applications: appsTable,
			prepAttempts,
			prepItems: prepItemsTable
		} = await import('../../src/lib/server/db/schema');

		const today = formatDateInZone(new Date(), 'Asia/Kolkata');

		// 1. Create active explicit sponsor SG job + 4 upcoming interviews (testing un-capped count)
		const activeSg = await createJob(db, actor, {
			companyName: 'Meridian Cloud Pte',
			title: 'Full Stack TypeScript Engineer',
			country: 'SG',
			city: 'Singapore',
			workMode: 'hybrid',
			experienceMinYears: 3,
			experienceMaxYears: 5,
			visaCategory: 'explicit_role_sponsor',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/meridian/1',
			technicalFitText: 'TypeScript React Next.js Node.js PostgreSQL Redis LLM'
		});
		const sgJobId = activeSg!.job.id;
		const appliedSg = await markJobAsApplied(db, actor, sgJobId, {
			actuallySubmitted: true
		});
		for (let i = 1; i <= 4; i += 1) {
			await createInterview(db, actor, appliedSg.applicationId, {
				roundLabel: `Round ${i}`,
				scheduledDate: addDaysToIsoDate(today, i),
				scheduledTime: '14:00',
				originalTimezone: 'Asia/Kolkata'
			});
		}

		// 2. Create archived Germany job + saved-draft application (must NOT inflate funnel or active country count)
		const archivedDe = await createJob(db, actor, {
			companyName: 'Closed Berlin GmbH',
			title: 'Backend Engineer',
			country: 'DE',
			city: 'Berlin',
			visaCategory: 'unknown',
			sourceStatus: 'closed',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/berlin/closed'
		});
		await db.insert(appsTable).values({
			userId: actor.userId,
			jobId: archivedDe!.job.id,
			companyNameSnapshot: 'Closed Berlin GmbH',
			roleTitleSnapshot: 'Backend Engineer',
			status: 'saved',
			appliedDate: null
		});

		// 3. Create ready SG role and verify_visa_first active AE role
		const activeSgReady = await createJob(db, actor, {
			companyName: 'Lattice Harbour Tech',
			title: 'Staff Frontend TypeScript Engineer',
			country: 'SG',
			city: 'Singapore',
			workMode: 'hybrid',
			experienceMinYears: 3,
			experienceMaxYears: 5,
			visaCategory: 'explicit_role_sponsor',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/lattice/1',
			technicalFitText: 'TypeScript React Next.js Node.js PostgreSQL Redis LLM'
		});
		await createJob(db, actor, {
			companyName: 'Gulf Compute FZCO',
			title: 'Senior Full Stack Engineer',
			country: 'AE',
			city: 'Dubai',
			workMode: 'hybrid',
			visaCategory: 'unknown',
			sourceStatus: 'active',
			verificationTier: 'verified_official',
			officialUrl: 'https://careers.example.test/gulf/1',
			technicalFitText: 'TypeScript React Next.js Node.js PostgreSQL'
		});

		const overview = await getTodayOverview(db, actor.userId);
		expect(overview.metrics.upcomingInterviews).toBe(4);
		expect(overview.readyOpportunities.some((j) => j.id === activeSgReady!.job.id)).toBe(true);
		expect(overview.verifyFirstCount).toBeGreaterThanOrEqual(1);
		expect(overview.verifyFirstOpportunities.some((j) => j.country === 'AE')).toBe(true);

		const insights = await getInsightsDashboard(db, actor.userId, '30d');
		expect(insights.funnel[0].count).toBe(1); // saved draft excluded
		expect(insights.activeOpportunitiesCount).toBe(3); // 2 SG + AE
		expect(insights.archivedOpportunitiesCount).toBe(1); // closed DE
		const deCountry = insights.countryBreakdown.find((c) => c.country === 'DE');
		expect(deCountry?.activeJobs).toBe(0);
		expect(deCountry?.archivedJobs).toBe(1);

		// 4. Verify 6-week practice window includes 35-day-old attempt, excludes future dates, and reports un-capped dueReviewCount
		const dueItems: string[] = [];
		for (let i = 0; i < 14; i += 1) {
			const item = await createPrepItem(db, actor, {
				category: 'technical',
				prompt: `Architecture question ${i + 1}`,
				suggestedAnswer: `Answer ${i + 1}`
			});
			dueItems.push(item.id);
		}
		const historyItem = await createPrepItem(db, actor, {
			category: 'behavioral',
			prompt: 'Tell me about a production reliability fix.',
			suggestedAnswer: 'Star example.'
		});
		// Add 14 past-due review attempts (must NOT be capped at 12) + 1 attempt 35 days ago + 1 future attempt
		for (const itemId of dueItems) {
			await recordPrepAttempt(db, actor, {
				prepItemId: itemId,
				responseText: 'Reviewed',
				revealedAnswer: true,
				confidence: 2,
				resultStatus: 'needs_review',
				minutesSpent: 5,
				markTaskDone: false
			});
			await db
				.update(prepItemsTable)
				.set({ needsReview: true, reviewDueDate: addDaysToIsoDate(today, -1) })
				.where(eq(prepItemsTable.id, itemId));
		}
		await db.insert(prepAttempts).values([
			{
				userId: actor.userId,
				prepItemId: historyItem.id,
				contentVersion: 1,
				practiceDate: addDaysToIsoDate(today, -35),
				responseText: 'Older week practice',
				revealedAnswer: true,
				confidence: 4,
				resultStatus: 'completed',
				minutesSpent: 5
			},
			{
				userId: actor.userId,
				prepItemId: historyItem.id,
				contentVersion: 1,
				practiceDate: addDaysToIsoDate(today, 3),
				responseText: 'Future dated attempt should be ignored',
				revealedAnswer: true,
				confidence: 5,
				resultStatus: 'completed',
				minutesSpent: 5
			}
		]);

		const summary = await getPracticeSummary(db, actor.userId, '30d');
		expect(summary.dueReviewCount).toBe(14);
		expect(summary.dueReviewItems).toHaveLength(12); // display preview still bounded
		// 30d window ignores future (+3d) and 35d-ago attempt, whereas weeklyPracticeTrend covers full 6w (including -35d!)
		expect(summary.totalAttempts).toBe(14);
		const totalIn6wTrend = summary.weeklyPracticeTrend.reduce((acc, w) => acc + w.count, 0);
		expect(totalIn6wTrend).toBe(15);
		expect(summary.heatmap30d).toHaveLength(30);
	});
});
