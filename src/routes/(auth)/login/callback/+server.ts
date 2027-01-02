import { redirect } from '@sveltejs/kit';
import {
	APP_BASE_URL,
	OAUTH_ALLOWED_EMAIL,
	OAUTH_ALLOWED_SUBJECT,
	OAUTH_CLIENT_ID,
	OAUTH_CLIENT_SECRET,
	OAUTH_ISSUER_URL,
	OAUTH_PROVIDER,
	OWNER_EMAIL
} from '$app/env/private';
import { writeAuditLog } from '#lib/server/audit/audit';
import { timingSafeEqualStrings, isSecureRequest } from '#lib/server/auth/crypto';
import {
	completeOAuthCallback,
	OAUTH_TX_COOKIE_NAME,
	type OAuthProviderKind
} from '#lib/server/auth/oauth';
import { ensureOwnerUser } from '#lib/server/auth/owner';
import { createOwnerSession, setSessionCookie } from '#lib/server/auth/session';
import { db } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, request, locals, getClientAddress }) => {
	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const txState = cookies.get(OAUTH_TX_COOKIE_NAME);
	const provider = OAUTH_PROVIDER as OAuthProviderKind | undefined;

	cookies.delete(OAUTH_TX_COOKIE_NAME, {
		path: '/login/callback',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureRequest(url, request)
	});

	if (!code || !state || !provider || !OAUTH_CLIENT_ID || !OAUTH_CLIENT_SECRET) {
		redirect(303, '/login?error=Invalid+OAuth+callback+parameters');
	}
	if (!txState || !timingSafeEqualStrings(txState, state)) {
		redirect(303, '/login?error=OAuth+browser+state+mismatch');
	}

	let redirectTo = '/today';
	try {
		const result = await completeOAuthCallback(
			db,
			{
				provider,
				clientId: OAUTH_CLIENT_ID,
				clientSecret: OAUTH_CLIENT_SECRET,
				issuerUrl: OAUTH_ISSUER_URL,
				allowedEmail: OAUTH_ALLOWED_EMAIL ?? (OAUTH_ALLOWED_SUBJECT ? undefined : OWNER_EMAIL),
				allowedSubject: OAUTH_ALLOWED_SUBJECT,
				baseUrl: APP_BASE_URL ?? url.origin
			},
			{ code, state }
		);

		const owner = await ensureOwnerUser(db, {
			email: result.email,
			name: result.name,
			issuer: result.issuer,
			subject: result.subject
		});

		const session = await createOwnerSession(db, {
			userId: owner.id,
			authMethod: `oauth_${provider}`,
			userAgent: request.headers.get('user-agent'),
			ipAddress: getClientAddress()
		});

		setSessionCookie(cookies, session.rawToken, isSecureRequest(url, request));
		await writeAuditLog(db, {
			userId: owner.id,
			actorType: 'owner',
			actorId: owner.id,
			action: 'auth.oauth_login',
			entityType: 'session',
			entityId: session.sessionId,
			requestId: locals.requestId,
			after: { provider, issuer: result.issuer }
		});
		redirectTo = result.redirectTo;
	} catch (err) {
		const message = err instanceof Error ? err.message : 'OAuth login rejected';
		redirect(303, `/login?error=${encodeURIComponent(message)}`);
	}

	redirect(303, redirectTo);
};
