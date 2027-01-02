import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { listAuditEntries, writeAuditLog } from '#lib/server/audit/audit';
import { db } from '#lib/server/db';
import { careerEvidence } from '#lib/server/db/schema';
import {
	getInsightsDashboard,
	getUserPreferences,
	type InsightsRange
} from '#lib/server/domain/insights';
import { getPracticeSummary } from '#lib/server/domain/preparation';
import { optStrField, strField } from '#lib/utils/form';
import { careerEvidenceCreateSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

const VALID_RANGES = new Set<InsightsRange>(['30d', '60d', '90d', 'all']);

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const rawEntity = url.searchParams.get('entityType') ?? 'all';
	const entityFilter = rawEntity && rawEntity !== 'all' ? rawEntity : undefined;
	const rawRange = (url.searchParams.get('range') ?? '30d') as InsightsRange;
	const range: InsightsRange = VALID_RANGES.has(rawRange) ? rawRange : '30d';

	const prefs = await getUserPreferences(db, actor.userId);
	const [dashboard, practiceSummary, auditEntries] = await Promise.all([
		getInsightsDashboard(db, actor.userId, range, prefs),
		getPracticeSummary(db, actor.userId, range, prefs.timezone),
		listAuditEntries(db, actor.userId, { entityType: entityFilter, limit: 50 })
	]);

	return {
		dashboard,
		practiceSummary,
		auditEntries,
		entityFilter: entityFilter ?? 'all',
		range
	};
};

export const actions: Actions = {
	addEvidence: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const techList = strField(fd, 'techStack')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);

		const parsed = careerEvidenceCreateSchema.safeParse({
			category: strField(fd, 'category') || 'production',
			title: strField(fd, 'title'),
			organizationOrProject: strField(fd, 'organizationOrProject'),
			summary: strField(fd, 'summary'),
			impactMetrics: optStrField(fd, 'impactMetrics'),
			techStack: techList,
			url: optStrField(fd, 'url')
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid evidence input.' });
		}

		const id = crypto.randomUUID();
		await db.insert(careerEvidence).values({
			id,
			userId: actor.userId,
			category: parsed.data.category,
			title: parsed.data.title,
			organizationOrProject: parsed.data.organizationOrProject,
			summary: parsed.data.summary,
			impactMetrics: parsed.data.impactMetrics ?? null,
			techStackJson: JSON.stringify(parsed.data.techStack),
			url: parsed.data.url ?? null,
			proofStatus: 'verified'
		});

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'career_evidence.create',
			entityType: 'career_evidence',
			entityId: id,
			requestId: locals.requestId,
			after: { category: parsed.data.category, title: parsed.data.title }
		});
		return { success: true };
	},

	deleteEvidence: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const id = strField(fd, 'evidenceId');
		if (!id) return fail(400, { error: 'Missing evidence ID.' });

		const deleted = await db
			.delete(careerEvidence)
			.where(and(eq(careerEvidence.id, id), eq(careerEvidence.userId, actor.userId)))
			.returning({ id: careerEvidence.id });

		if (deleted.length > 0) {
			await writeAuditLog(db, {
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				action: 'career_evidence.delete',
				entityType: 'career_evidence',
				entityId: id,
				requestId: locals.requestId
			});
		}
		return { success: true };
	}
};
