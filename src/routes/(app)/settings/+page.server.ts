import { fail, redirect } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { writeAuditLog } from '#lib/server/audit/audit';
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { isSecureRequest } from '#lib/server/auth/crypto';
import {
	createApiCredential,
	listApiCredentials,
	revokeApiCredential
} from '#lib/server/auth/credentials';
import { clearSessionCookie, revokeAllOwnerSessions } from '#lib/server/auth/session';

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
import { db } from '#lib/server/db';
import { API_SCOPES, importRuns, reviewQueue, type ApiScope } from '#lib/server/db/schema';
import { DomainError } from '#lib/server/domain/errors';
import { getUserPreferences, updateUserPreferences } from '#lib/server/domain/insights';
import {
	commitImportRun,
	runImportDryRun,
	type ImportDryRunReport
} from '#lib/server/imports/engine';
import { parseImportBuffer } from '#lib/server/imports/workbook';
import { numField, optStrField, strField } from '#lib/utils/form';
import { apiCredentialCreateSchema, preferencesUpdateSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const tabParam = url.searchParams.get('tab');
	const tab =
		tabParam === 'tokens' ||
		tabParam === 'import' ||
		tabParam === 'exports' ||
		tabParam === 'security'
			? tabParam
			: 'preferences';

	const [prefs, credentials, runs, pendingReview] = await Promise.all([
		getUserPreferences(db, actor.userId),
		listApiCredentials(db, actor.userId),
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
		tab,
		prefs,
		credentials,
		availableScopes: API_SCOPES,
		runs: runs.map((r) => {
			try {
				const parsed = JSON.parse(r.dryRunReportJson) as { report?: ImportDryRunReport };
				return {
					...r,
					report: parsed.report ?? null
				};
			} catch {
				return {
					...r,
					report: null as ImportDryRunReport | null
				};
			}
		}),
		pendingReview: pendingReview.filter((item) => item.status === 'pending')
	};
};

export const actions: Actions = {
	savePreferences: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = preferencesUpdateSchema.safeParse({
			timezone: strField(fd, 'timezone') || 'Asia/Kolkata',
			weeklyTarget: numField(fd, 'weeklyTarget') ?? 10,
			followUpDays: numField(fd, 'followUpDays') ?? 5,
			secondFollowUpDays: numField(fd, 'secondFollowUpDays') ?? 10,
			dailyActionMinutes: numField(fd, 'dailyActionMinutes') ?? 45,
			offerTargetDate: optStrField(fd, 'offerTargetDate') ?? null,
			theme: strField(fd, 'theme') || 'system',
			density: strField(fd, 'density') || 'comfortable',
			defaultResumeVersion: strField(fd, 'defaultResumeVersion') || 'v2026-fullstack-intl',
			sourcePolicyNote: strField(fd, 'sourcePolicyNote')
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid preferences.' });
		}

		await updateUserPreferences(
			db,
			{
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				requestId: locals.requestId
			},
			parsed.data
		);
		return { savedPrefs: true };
	},

	createCredential: async ({ request, locals }) => {
		const actor = locals.actor!;
		const rl = await checkRateLimit(db, `ui:credential_create:${actor.userId}`, 20, 300);
		if (!rl.allowed) {
			return fail(429, { error: 'Too many credential creation attempts. Please wait a moment.' });
		}
		const fd = await request.formData();
		const scopes = fd
			.getAll('scopes')
			.filter(
				(v): v is ApiScope => typeof v === 'string' && (API_SCOPES as readonly string[]).includes(v)
			);

		const parsed = apiCredentialCreateSchema.safeParse({
			name: strField(fd, 'name'),
			scopes,
			expiresInDays: numField(fd, 'expiresInDays')
		});
		if (!parsed.success) {
			return fail(422, {
				error: parsed.error.issues[0]?.message ?? 'Provide a token name and at least one scope.'
			});
		}

		const created = await createApiCredential(db, {
			userId: actor.userId,
			name: parsed.data.name,
			scopes: parsed.data.scopes,
			expiresInDays: parsed.data.expiresInDays ?? null
		});

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: 'owner',
			actorId: actor.userId,
			action: 'credential.create',
			entityType: 'api_credential',
			entityId: created.id,
			requestId: locals.requestId,
			after: { name: created.name, scopes: created.scopes }
		});

		return {
			createdToken: {
				name: created.name,
				rawToken: created.rawToken,
				scopes: created.scopes,
				expiresAt: created.expiresAt
			}
		};
	},

	revokeCredential: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const credentialId = strField(fd, 'credentialId');
		if (!credentialId) return fail(400, { error: 'Missing credential ID.' });

		const revoked = await revokeApiCredential(db, actor.userId, credentialId);
		if (revoked) {
			await writeAuditLog(db, {
				userId: actor.userId,
				actorType: 'owner',
				actorId: actor.userId,
				action: 'credential.revoke',
				entityType: 'api_credential',
				entityId: credentialId,
				requestId: locals.requestId
			});
		}
		return { revoked };
	},

	revokeAllSessions: async ({ locals, cookies, url, request }) => {
		const actor = locals.actor!;
		await revokeAllOwnerSessions(db, actor.userId);
		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: 'owner',
			actorId: actor.userId,
			action: 'auth.revoke_all_sessions',
			entityType: 'user',
			entityId: actor.userId,
			requestId: locals.requestId
		});
		clearSessionCookie(cookies, isSecureRequest(url, request));
		redirect(303, '/login');
	},

	dryRun: async ({ request, locals }) => {
		const actor = locals.actor!;
		const rl = await checkRateLimit(db, `ui:import_dry_run:${actor.userId}`, 30, 60);
		if (!rl.allowed) {
			return fail(429, { error: 'Too many import preview requests. Please wait a minute.' });
		}
		const contentLength = Number(request.headers.get('content-length') ?? '0');
		if (Number.isFinite(contentLength) && contentLength > MAX_IMPORT_BYTES + 1024 * 1024) {
			return fail(413, { error: 'Import upload exceeds the 15 MiB maximum limit.' });
		}
		const fd = await request.formData();
		const fileEntry = fd.get('file');
		if (!(fileEntry instanceof File) || fileEntry.size === 0) {
			return fail(422, { error: 'Select an .xlsx, .csv, or .json export file to preview.' });
		}
		if (fileEntry.size > MAX_IMPORT_BYTES) {
			return fail(413, { error: 'Import file exceeds the 15 MiB maximum upload limit.' });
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
		const rl = await checkRateLimit(db, `ui:import_commit:${actor.userId}`, 15, 60);
		if (!rl.allowed) {
			return fail(429, { error: 'Too many import commits. Please wait a minute.' });
		}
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
