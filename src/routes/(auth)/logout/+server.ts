import { redirect } from '@sveltejs/kit';
import { writeAuditLog } from '#lib/server/audit/audit';
import { clearSessionCookie, revokeSession } from '#lib/server/auth/session';
import { db } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, cookies, url }) => {
	if (locals.actor?.sessionId) {
		await revokeSession(db, locals.actor.sessionId, locals.actor.userId);
		await writeAuditLog(db, {
			userId: locals.actor.userId,
			actorType: 'owner',
			actorId: locals.actor.userId,
			action: 'auth.logout',
			entityType: 'session',
			entityId: locals.actor.sessionId,
			requestId: locals.requestId
		});
	}
	clearSessionCookie(cookies, url.protocol === 'https:');
	redirect(303, '/login');
};
