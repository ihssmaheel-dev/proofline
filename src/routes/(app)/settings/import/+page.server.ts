import { fail } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { writeAuditLog } from '#lib/server/audit/audit';
import { db } from '#lib/server/db';
import { importRuns, reviewQueue } from '#lib/server/db/schema';
import { DomainError } from '#lib/server/domain/errors';
import {
	commitImportRun,
	runImportDryRun,
	type ImportDryRunReport
} from '#lib/server/imports/engine';
import { parseImportBuffer } from '#lib/server/imports/workbook';
import { optStrField, strField } from '#lib/utils/form';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = locals.actor!;
	const [runs, pendingReview] = await Promise.all([
		db
			.select({
				id: importRuns.id,
				sourceName: importRuns.sourceName,
				sourceFormat: importRuns.sourceFormat,
				checksum: importRuns.checksum,
				status: importRuns.status,
				backupExportId: importRuns.backupExportId,
				totalRows: importRuns.totalRows,
				createdCount: importRuns.createdCount,
				updatedCount: importRuns.updatedCount,
				unchangedCount: importRuns.unchangedCount,
				conflictCount: importRuns.conflictCount,
				dryRunReportJson: importRuns.dryRunReportJson,
				committedAt: importRuns.committedAt,
				createdAt: importRuns.createdAt
			})
			.from(importRuns)
			.where(eq(importRuns.userId, actor.userId))
			.orderBy(desc(importRuns.createdAt))
			.limit(10),
		db
			.select()
			.from(reviewQueue)
			.where(eq(reviewQueue.userId, actor.userId))
			.orderBy(desc(reviewQueue.createdAt))
			.limit(30)
	]);

	return {
		runs: runs.map((r) => {
			const parsed = JSON.parse(r.dryRunReportJson) as { report?: ImportDryRunReport };
			return {
				...r,
				report: parsed.report ?? null
			};
		}),
		pendingReview: pendingReview.filter((item) => item.status === 'pending')
	};
};

export const actions: Actions = {
	dryRun: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const fileEntry = fd.get('file');
		if (!(fileEntry instanceof File) || fileEntry.size === 0) {
			return fail(422, { error: 'Select an .xlsx, .csv, or .json export file to preview.' });
		}

		const sheetHint = optStrField(fd, 'sheetHint') ?? undefined;
		try {
			const buffer = Buffer.from(await fileEntry.arrayBuffer());
			const parsed = await parseImportBuffer(buffer, fileEntry.name, sheetHint);
			const report = await runImportDryRun(db, actor.userId, {
				sourceName: fileEntry.name,
				sourceFormat: parsed.format,
				sheets: parsed.sheets
			});
			return { dryRunReport: report };
		} catch (err) {
			return fail(422, {
				error: err instanceof Error ? err.message : 'Failed to parse import file.'
			});
		}
	},

	commit: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const importRunId = strField(fd, 'importRunId');
		const backupConfirmed = fd.get('backupConfirmed') === 'true';

		if (!importRunId) return fail(400, { error: 'Missing import run ID.' });
		if (!backupConfirmed) {
			return fail(422, { error: 'Confirm backup readiness before committing import.' });
		}

		try {
			const result = await commitImportRun(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				importRunId,
				{ backupConfirmed: true }
			);
			return { commitResult: result };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	resolveReview: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const reviewId = strField(fd, 'reviewId');
		const actionStatus = strField(fd, 'resolution') === 'dismissed' ? 'dismissed' : 'resolved';
		const note = optStrField(fd, 'note');

		if (!reviewId) return fail(400, { error: 'Missing review item ID.' });

		const updated = await db
			.update(reviewQueue)
			.set({
				status: actionStatus,
				resolutionNote: note ?? `Marked ${actionStatus} by owner`,
				resolvedAt: new Date().toISOString()
			})
			.where(and(eq(reviewQueue.id, reviewId), eq(reviewQueue.userId, actor.userId)))
			.returning({ id: reviewQueue.id });

		if (updated.length > 0) {
			await writeAuditLog(db, {
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				action: `review_queue.${actionStatus}`,
				entityType: 'review_queue',
				entityId: reviewId,
				requestId: locals.requestId
			});
		}

		return { resolved: true };
	}
};
