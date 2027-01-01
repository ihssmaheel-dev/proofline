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
});
