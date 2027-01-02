import { sha256Hex } from '#lib/server/auth/crypto';
import { db } from '#lib/server/db';
import {
	getPublicResume,
	getShareByTokenHash,
	incrementShareView
} from '#lib/server/domain/resumes';
import { generateResumePdf, pdfContentDisposition } from '#lib/server/resume-pdf';
import { verifyShareUnlockCookie } from '#lib/server/share-auth';
import { buildResumePdfFilename } from '#lib/resume/format';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, cookies }) => {
	const securityHeaders = {
		'X-Robots-Tag': 'noindex, nofollow',
		'Referrer-Policy': 'no-referrer',
		'Cache-Control': 'no-store'
	};

	const tokenHash = sha256Hex(params.token);
	// Light share check first; the resume blob is fetched only once the
	// download is actually authorised (not for revoked/expired/locked hits).
	const share = await getShareByTokenHash(db, tokenHash);

	if (!share) {
		return new Response('Share link not found.', { status: 404, headers: securityHeaders });
	}
	if (share.revokedAt) {
		return new Response('This share link has been revoked.', {
			status: 410,
			headers: securityHeaders
		});
	}
	if (share.expiresAt && share.expiresAt <= new Date().toISOString()) {
		return new Response('This share link has expired.', { status: 410, headers: securityHeaders });
	}

	if (share.passwordHash) {
		const cookieVal = cookies.get(`rs_share_${share.id}`);
		if (!verifyShareUnlockCookie(cookieVal, share.id, share.tokenHash, share.passwordHash)) {
			return new Response(null, {
				status: 302,
				headers: {
					...securityHeaders,
					Location: `/s/${encodeURIComponent(params.token)}?download=1`
				}
			});
		}
	}

	const resume = await getPublicResume(db, share.resumeId);
	if (!resume) {
		return new Response('Share link not found.', { status: 404, headers: securityHeaders });
	}
	if (!share.lastViewedAt || Date.now() - new Date(share.lastViewedAt).getTime() > 60_000) {
		await incrementShareView(db, share.id).catch(() => {});
	}

	const pdfBytes = await generateResumePdf({
		title: resume.title,
		company: '',
		tags: '',
		content: resume.content,
		style: resume.style
	});

	return new Response(new Uint8Array(pdfBytes), {
		headers: {
			...securityHeaders,
			'Content-Type': 'application/pdf',
			'Content-Disposition': pdfContentDisposition(
				buildResumePdfFilename({
					name: resume.content.name,
					role: resume.content.role,
					title: resume.title
				})
			)
		}
	});
};
