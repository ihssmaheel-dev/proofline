import { count, desc, eq } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	agencyReferences,
	applicationEvents,
	applications,
	auditLog,
	careerEvidence,
	companies,
	contacts,
	dailyPlans,
	emailEvents,
	interviews,
	jobSources,
	jobs,
	offers,
	prepAssignments,
	prepAttempts,
	prepCategories,
	prepItemVersions,
	prepItems,
	researchRuns,
	searchStrategy,
	syncRuns,
	tasks,
	userPreferences
} from '../db/schema';
import { serializeCsv } from './csv';

export async function buildWorkspaceJsonBackup(db: DbClient, userId: string) {
	const [
		prefs,
		compRows,
		jobRows,
		sourceRows,
		appRows,
		eventRows,
		interviewRows,
		offerRows,
		contactRows,
		taskRows,
		planRows,
		evidenceRows,
		agencyRows,
		strategyRows,
		researchRows,
		syncRows,
		emailRows,
		prepCategoryRows,
		prepItemRows,
		prepVersionRows,
		prepAssignmentRows,
		prepAttemptRows,
		auditRows
	] = await Promise.all([
		db.select().from(userPreferences).where(eq(userPreferences.userId, userId)),
		db.select().from(companies).where(eq(companies.userId, userId)),
		db.select().from(jobs).where(eq(jobs.userId, userId)),
		db.select().from(jobSources).where(eq(jobSources.userId, userId)),
		db.select().from(applications).where(eq(applications.userId, userId)),
		db.select().from(applicationEvents).where(eq(applicationEvents.userId, userId)),
		db.select().from(interviews).where(eq(interviews.userId, userId)),
		db.select().from(offers).where(eq(offers.userId, userId)),
		db.select().from(contacts).where(eq(contacts.userId, userId)),
		db.select().from(tasks).where(eq(tasks.userId, userId)),
		db.select().from(dailyPlans).where(eq(dailyPlans.userId, userId)),
		db.select().from(careerEvidence).where(eq(careerEvidence.userId, userId)),
		db.select().from(agencyReferences).where(eq(agencyReferences.userId, userId)),
		db.select().from(searchStrategy).where(eq(searchStrategy.userId, userId)),
		db.select().from(researchRuns).where(eq(researchRuns.userId, userId)),
		db.select().from(syncRuns).where(eq(syncRuns.userId, userId)),
		db.select().from(emailEvents).where(eq(emailEvents.userId, userId)),
		db.select().from(prepCategories).where(eq(prepCategories.userId, userId)),
		db.select().from(prepItems).where(eq(prepItems.userId, userId)),
		db.select().from(prepItemVersions).where(eq(prepItemVersions.userId, userId)),
		db.select().from(prepAssignments).where(eq(prepAssignments.userId, userId)),
		db.select().from(prepAttempts).where(eq(prepAttempts.userId, userId)),
		db
			.select()
			.from(auditLog)
			.where(eq(auditLog.userId, userId))
			.orderBy(desc(auditLog.createdAt))
			.limit(500)
	]);

	return {
		exportedAt: new Date().toISOString(),
		schemaVersion: '1.1',
		preferences: prefs[0] ?? null,
		counts: {
			companies: compRows.length,
			jobs: jobRows.length,
			applications: appRows.length,
			interviews: interviewRows.length,
			offers: offerRows.length,
			contacts: contactRows.length,
			tasks: taskRows.length,
			emailEvents: emailRows.length,
			prepItems: prepItemRows.length,
			prepAttempts: prepAttemptRows.length
		},
		data: {
			companies: compRows,
			jobs: jobRows,
			jobSources: sourceRows,
			applications: appRows,
			applicationEvents: eventRows,
			interviews: interviewRows,
			offers: offerRows,
			contacts: contactRows,
			tasks: taskRows,
			dailyPlans: planRows,
			careerEvidence: evidenceRows,
			agencyReferences: agencyRows,
			searchStrategy: strategyRows,
			researchRuns: researchRows,
			syncRuns: syncRows,
			emailEvents: emailRows,
			prepCategories: prepCategoryRows,
			prepItems: prepItemRows,
			prepItemVersions: prepVersionRows,
			prepAssignments: prepAssignmentRows,
			prepAttempts: prepAttemptRows,
			auditLog: auditRows
		}
	};
}

export async function countWorkspaceEntities(db: DbClient, userId: string) {
	const [
		compCount,
		jobCount,
		appCount,
		interviewCount,
		offerCount,
		contactCount,
		taskCount,
		emailCount,
		prepItemCount,
		prepAttemptCount
	] = await Promise.all([
		db.select({ c: count() }).from(companies).where(eq(companies.userId, userId)),
		db.select({ c: count() }).from(jobs).where(eq(jobs.userId, userId)),
		db.select({ c: count() }).from(applications).where(eq(applications.userId, userId)),
		db.select({ c: count() }).from(interviews).where(eq(interviews.userId, userId)),
		db.select({ c: count() }).from(offers).where(eq(offers.userId, userId)),
		db.select({ c: count() }).from(contacts).where(eq(contacts.userId, userId)),
		db.select({ c: count() }).from(tasks).where(eq(tasks.userId, userId)),
		db.select({ c: count() }).from(emailEvents).where(eq(emailEvents.userId, userId)),
		db.select({ c: count() }).from(prepItems).where(eq(prepItems.userId, userId)),
		db.select({ c: count() }).from(prepAttempts).where(eq(prepAttempts.userId, userId))
	]);

	return {
		companies: Number(compCount[0]?.c ?? 0),
		jobs: Number(jobCount[0]?.c ?? 0),
		applications: Number(appCount[0]?.c ?? 0),
		interviews: Number(interviewCount[0]?.c ?? 0),
		offers: Number(offerCount[0]?.c ?? 0),
		contacts: Number(contactCount[0]?.c ?? 0),
		tasks: Number(taskCount[0]?.c ?? 0),
		emailEvents: Number(emailCount[0]?.c ?? 0),
		prepItems: Number(prepItemCount[0]?.c ?? 0),
		prepAttempts: Number(prepAttemptCount[0]?.c ?? 0)
	};
}

export async function exportEntityCsv(
	db: DbClient,
	userId: string,
	entity: 'applications' | 'jobs' | 'contacts' | 'companies'
): Promise<{ filename: string; csv: string }> {
	if (entity === 'applications') {
		const rows = await db
			.select()
			.from(applications)
			.where(eq(applications.userId, userId))
			.orderBy(desc(applications.appliedDate));
		return {
			filename: `proofline-applications-${new Date().toISOString().slice(0, 10)}.csv`,
			csv: serializeCsv(
				[
					'Application ID',
					'Legacy ID',
					'Company',
					'Role Title',
					'Country',
					'Location',
					'Work Mode',
					'Status',
					'Applied Date',
					'First Response',
					'Last Contact',
					'Resume Version',
					'Source',
					'Application URL',
					'Notes'
				],
				rows.map((r) => [
					r.id,
					r.legacyId,
					r.companyNameSnapshot,
					r.roleTitleSnapshot,
					r.countrySnapshot,
					r.locationSnapshot,
					r.workMode,
					r.status,
					r.appliedDate,
					r.firstResponseAt,
					r.lastContactAt,
					r.resumeVersion,
					r.sourceName,
					r.applicationUrl,
					r.notes
				])
			)
		};
	}

	if (entity === 'jobs') {
		const rows = await db
			.select({ job: jobs, companyName: companies.name })
			.from(jobs)
			.innerJoin(companies, eq(jobs.companyId, companies.id))
			.where(eq(jobs.userId, userId))
			.orderBy(desc(jobs.priorityScore));
		return {
			filename: `proofline-opportunities-${new Date().toISOString().slice(0, 10)}.csv`,
			csv: serializeCsv(
				[
					'Opportunity ID',
					'Legacy ID',
					'Company',
					'Role',
					'Country',
					'City',
					'Work Mode',
					'Score',
					'Recommendation',
					'Stage',
					'Visa Category',
					'Visa Evidence',
					'Posted At',
					'Checked At',
					'Official URL',
					'Personal Notes'
				],
				rows.map(({ job: j, companyName }) => [
					j.id,
					j.legacyId,
					companyName,
					j.title,
					j.country,
					j.city,
					j.workMode,
					j.priorityScore,
					j.recommendation,
					j.opportunityStage,
					j.visaCategory,
					j.visaEvidence,
					j.postedAt,
					j.checkedAt,
					j.officialUrl,
					j.manualNotes
				])
			)
		};
	}

	if (entity === 'contacts') {
		const rows = await db
			.select({ contact: contacts, companyName: companies.name })
			.from(contacts)
			.leftJoin(companies, eq(contacts.companyId, companies.id))
			.where(eq(contacts.userId, userId));
		return {
			filename: `proofline-contacts-${new Date().toISOString().slice(0, 10)}.csv`,
			csv: serializeCsv(
				[
					'Contact ID',
					'Name',
					'Company',
					'Role',
					'Public Work Email',
					'Verified Profile',
					'Verified',
					'Notes'
				],
				rows.map(({ contact: c, companyName }) => [
					c.id,
					c.name,
					companyName,
					c.roleTitle,
					c.publicWorkEmail,
					c.verifiedProfileUrl,
					c.isVerified ? 'true' : 'false',
					c.notes
				])
			)
		};
	}

	const compRows = await db.select().from(companies).where(eq(companies.userId, userId));
	return {
		filename: `proofline-companies-${new Date().toISOString().slice(0, 10)}.csv`,
		csv: serializeCsv(
			[
				'Company ID',
				'Name',
				'Country',
				'City',
				'Research Status',
				'Sponsor Track Record',
				'Careers URL',
				'Notes'
			],
			compRows.map((c) => [
				c.id,
				c.name,
				c.country,
				c.city,
				c.researchStatus,
				c.sponsorTrackRecord,
				c.careersUrl,
				c.notes
			])
		)
	};
}
