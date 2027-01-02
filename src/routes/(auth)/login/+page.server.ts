import { fail, redirect } from '@sveltejs/kit';
import {
	ALLOW_LOCAL_LOGIN,
	APP_BASE_URL,
	OAUTH_ALLOWED_EMAIL,
	OAUTH_ALLOWED_SUBJECT,
	OAUTH_CLIENT_ID,
	OAUTH_CLIENT_SECRET,
	OAUTH_ISSUER_URL,
	OAUTH_PROVIDER,
	OWNER_EMAIL,
	OWNER_NAME,
	OWNER_PASSCODE,
	OWNER_PASSCODE_HASH
} from '$app/env/private';
import { writeAuditLog } from '#lib/server/audit/audit';
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { isSecureRequest, timingSafeEqualStrings, verifyPasscode } from '#lib/server/auth/crypto';
import {
	beginOAuthAuthorization,
	OAUTH_TX_COOKIE_NAME,
	sanitizeRelativeRedirect,
	type OAuthProviderKind
} from '#lib/server/auth/oauth';
import { ensureOwnerUser } from '#lib/server/auth/owner';
import { createOwnerSession, setSessionCookie } from '#lib/server/auth/session';
import { db } from '#lib/server/db';
import { strField } from '#lib/utils/form';
import type { Actions, PageServerLoad } from './$types';

function getConfiguredOAuthProvider(): OAuthProviderKind | null {
	if (
		(OAUTH_PROVIDER === 'github' || OAUTH_PROVIDER === 'google' || OAUTH_PROVIDER === 'oidc') &&
		OAUTH_CLIENT_ID &&
		OAUTH_CLIENT_SECRET
	) {
		return OAUTH_PROVIDER;
	}
	return null;
}

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
	oauth_invalid_params: 'OAuth callback was missing required authorization parameters.',
	oauth_state_mismatch: 'OAuth browser session expired or mismatched. Try signing in again.',
	oauth_failed: 'OAuth sign-in was rejected. Verify allowlist credentials and retry.'
};

export const load: PageServerLoad = ({ locals, url }) => {
	const redirectTo = sanitizeRelativeRedirect(url.searchParams.get('next'));
	if (locals.actor?.actorType === 'owner') {
		redirect(303, redirectTo);
	}

	const oauthProvider = getConfiguredOAuthProvider();
	const localLoginEnabled = Boolean(ALLOW_LOCAL_LOGIN && (OWNER_PASSCODE_HASH || OWNER_PASSCODE));
	const errorCode = url.searchParams.get('error');

	return {
		oauthProvider,
		localLoginEnabled,
		redirectTo,
		oauthError: errorCode
			? (OAUTH_ERROR_MESSAGES[errorCode] ?? OAUTH_ERROR_MESSAGES.oauth_failed)
			: null
	};
};

export const actions: Actions = {
	localLogin: async ({ request, cookies, url, locals, getClientAddress }) => {
		if (!ALLOW_LOCAL_LOGIN || (!OWNER_PASSCODE_HASH && !OWNER_PASSCODE)) {
			return fail(403, { error: 'Local passcode login is disabled on this environment.' });
		}

		const clientKey = `auth:login:${getClientAddress()}`;
		const limit = await checkRateLimit(db, clientKey, 12, 300);
		if (!limit.allowed) {
			return fail(429, { error: 'Too many login attempts. Please wait a few minutes.' });
		}

		const formData = await request.formData();
		const passcode = strField(formData, 'passcode');
		const redirectTo = sanitizeRelativeRedirect(strField(formData, 'redirectTo') || '/today');

		let valid = false;
		if (!passcode) {
			valid = false;
		} else if (OWNER_PASSCODE_HASH) {
			valid = verifyPasscode(passcode, OWNER_PASSCODE_HASH);
		} else if (OWNER_PASSCODE) {
			valid = timingSafeEqualStrings(passcode, OWNER_PASSCODE);
		}

		if (!valid) {
			const owner = await ensureOwnerUser(db, { email: OWNER_EMAIL, name: OWNER_NAME });
			await writeAuditLog(db, {
				userId: owner.id,
				actorType: 'system',
				actorId: 'auth_login',
				action: 'auth.login_failed',
				entityType: 'session',
				entityId: 'failed_local_login',
				requestId: locals.requestId,
				after: { authMethod: 'local_passcode' }
			});
			return fail(401, { error: 'Invalid owner passcode.' });
		}

		const owner = await ensureOwnerUser(db, { email: OWNER_EMAIL, name: OWNER_NAME });
		const session = await createOwnerSession(db, {
			userId: owner.id,
			authMethod: 'local_passcode',
			userAgent: request.headers.get('user-agent'),
			ipAddress: getClientAddress()
		});

		setSessionCookie(cookies, session.rawToken, isSecureRequest(url, request));
		await writeAuditLog(db, {
			userId: owner.id,
			actorType: 'owner',
			actorId: owner.id,
			action: 'auth.login',
			entityType: 'session',
			entityId: session.sessionId,
			requestId: locals.requestId,
			after: { authMethod: 'local_passcode' }
		});

		redirect(303, redirectTo);
	},

	oauthStart: async ({ request, url, cookies, getClientAddress }) => {
		const provider = getConfiguredOAuthProvider();
		if (!provider || !OAUTH_CLIENT_ID || !OAUTH_CLIENT_SECRET) {
			return fail(400, { error: 'OAuth provider is not configured.' });
		}
		const rate = await checkRateLimit(db, `auth:oauth:${getClientAddress()}`, 25, 300);
		if (!rate.allowed) {
			return fail(429, { error: 'Too many login attempts. Please wait a few minutes.' });
		}
		const formData = await request.formData();
		const redirectTo = sanitizeRelativeRedirect(strField(formData, 'redirectTo') || '/today');
		const baseUrl = APP_BASE_URL ?? url.origin;

		const { authUrl, state } = await beginOAuthAuthorization(
			db,
			{
				provider,
				clientId: OAUTH_CLIENT_ID,
				clientSecret: OAUTH_CLIENT_SECRET,
				issuerUrl: OAUTH_ISSUER_URL,
				allowedEmail: OAUTH_ALLOWED_EMAIL ?? (OAUTH_ALLOWED_SUBJECT ? undefined : OWNER_EMAIL),
				allowedSubject: OAUTH_ALLOWED_SUBJECT,
				baseUrl
			},
			redirectTo
		);

		cookies.set(OAUTH_TX_COOKIE_NAME, state, {
			path: '/login/callback',
			httpOnly: true,
			sameSite: 'lax',
			secure: isSecureRequest(url, request),
			maxAge: 600
		});

		redirect(302, authUrl);
	}
};
