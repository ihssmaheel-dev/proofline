import { fail } from '@sveltejs/kit';
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { verifyPasscode } from '#lib/server/auth/crypto';
import { sha256Hex } from '#lib/server/auth/crypto';
import { db } from '#lib/server/db';
import {
	getPublicResume,
	getResumeTitle,
	getShareByTokenHash,
	incrementShareView,
	shareIsActive
} from '#lib/server/domain/resumes';
import { signShareUnlockCookie, verifyShareUnlockCookie } from '#lib/server/share-auth';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies, url, setHeaders }) => {
	setHeaders({
		'X-Robots-Tag': 'noindex, nofollow',
		'Referrer-Policy': 'no-referrer',
		'Cache-Control': 'private, no-store'
	});

	const autoDownload = url.searchParams.get('download') === '1';
	const tokenHash = sha256Hex(params.token);
	// Light share-only lookup first: revoked/expired/locked responses must
	// not pay for full resume content/style blob reads from Turso.
	const share = await getShareByTokenHash(db, tokenHash);

	if (!share) {
		return { state: 'not_found' as const, autoDownload: false };
	}
	if (share.revokedAt) {
		return { state: 'revoked' as const, label: share.label, autoDownload: false };
	}
	if (share.expiresAt && share.expiresAt <= new Date().toISOString()) {
		return { state: 'expired' as const, label: share.label, autoDownload: false };
	}

	if (share.passwordHash) {
		const cookieName = `rs_share_${share.id}`;
		const unlocked = verifyShareUnlockCookie(
			cookies.get(cookieName),
			share.id,
			share.tokenHash,
			share.passwordHash
		);
		if (!unlocked) {
			return {
				state: 'locked' as const,
				label: share.label,
				title: (await getResumeTitle(db, share.resumeId)) ?? '',
				autoDownload
			};
		}
	}

	const resume = await getPublicResume(db, share.resumeId);
	if (!resume) {
		return { state: 'not_found' as const, autoDownload: false };
	}

	// Throttle view writes: at most one Turso write per view per minute.
	if (!share.lastViewedAt || Date.now() - new Date(share.lastViewedAt).getTime() > 60_000) {
		await incrementShareView(db, share.id).catch(() => {});
	}

	return {
		state: 'active' as const,
		label: share.label,
		autoDownload,
		resume
	};
};

export const actions: Actions = {
	unlock: async ({ params, request, cookies, url }) => {
		const formData = await request.formData();
		const rawPasscode = formData.get('passcode');
		const passcode = typeof rawPasscode === 'string' ? rawPasscode.trim() : '';

		const tokenHash = sha256Hex(params.token);
		const share = await getShareByTokenHash(db, tokenHash);

		if (!share || !shareIsActive(share)) {
			return fail(404, { error: 'Share link is unavailable or revoked.' });
		}
		if (!share.passwordHash) {
			return { unlocked: true };
		}

		// DB-backed throttle (holds across serverless instances): 5/min.
		const limit = await checkRateLimit(db, `share-unlock:${share.tokenHash}`, 5, 60);
		if (!limit.allowed) {
			return fail(429, { error: 'Too many attempts. Please wait a minute and try again.' });
		}

		// Cap input before the (intentionally expensive) scrypt verify.
		const passcodeOk =
			passcode.length > 0 && passcode.length <= 128 && verifyPasscode(passcode, share.passwordHash);
		if (!passcodeOk) {
			await new Promise((resolve) => setTimeout(resolve, 400));
			return fail(403, { error: 'Incorrect passcode. Please try again.' });
		}

		const cookieVal = signShareUnlockCookie(share.id, share.tokenHash, share.passwordHash);
		cookies.set(`rs_share_${share.id}`, cookieVal, {
			path: `/s/${params.token}`,
			httpOnly: true,
			sameSite: 'lax',
			secure: url.protocol === 'https:',
			maxAge: 60 * 60
		});

		return { unlocked: true };
	}
};
