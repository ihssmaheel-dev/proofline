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
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { isSecureRequest } from '#lib/server/auth/crypto';
import {
	beginOAuthAuthorization,
	OAUTH_TX_COOKIE_NAME,
	sanitizeRelativeRedirect,
	type OAuthProviderKind
} from '#lib/server/auth/oauth';
import { db } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, request, getClientAddress }) => {
	const provider: OAuthProviderKind | null =
		OAUTH_PROVIDER === 'github' || OAUTH_PROVIDER === 'google' || OAUTH_PROVIDER === 'oidc'
			? OAUTH_PROVIDER
			: null;

	if (!provider || !OAUTH_CLIENT_ID || !OAUTH_CLIENT_SECRET) {
		redirect(303, '/login?error=OAuth+provider+is+not+configured');
	}

	const rate = await checkRateLimit(db, `auth:oauth:${getClientAddress()}`, 25, 300);
	if (!rate.allowed) {
		redirect(303, '/login?error=Too+many+login+attempts');
	}

	const redirectTo = sanitizeRelativeRedirect(url.searchParams.get('next'));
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
};
