import { fail, redirect } from '@sveltejs/kit';
import { writeAuditLog } from '#lib/server/audit/audit';
import {
	createApiCredential,
	listApiCredentials,
	revokeApiCredential
} from '#lib/server/auth/credentials';
import { clearSessionCookie, revokeAllOwnerSessions } from '#lib/server/auth/session';
import { db } from '#lib/server/db';
import { API_SCOPES, type ApiScope } from '#lib/server/db/schema';
import { getUserPreferences, updateUserPreferences } from '#lib/server/domain/insights';
import { numField, strField } from '#lib/utils/form';
import { apiCredentialCreateSchema, preferencesUpdateSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const actor = locals.actor!;
	const [prefs, credentials] = await Promise.all([
		getUserPreferences(db, actor.userId),
		listApiCredentials(db, actor.userId)
	]);

	return {
		prefs,
		credentials,
		availableScopes: API_SCOPES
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

	revokeAllSessions: async ({ locals, cookies, url }) => {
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
		clearSessionCookie(cookies, url.protocol === 'https:');
		redirect(303, '/login');
	}
};
