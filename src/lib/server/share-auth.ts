import crypto from 'node:crypto';
import { SESSION_SECRET } from '$app/env/private';

/**
 * Share-unlock cookie value: `<exp>.<hmac>` where exp is a unix-seconds
 * expiry embedded in the signed payload. A captured cookie therefore
 * stops working after expiry even if replayed manually, and rotating the
 * share passcode (re-hash) invalidates it immediately.
 */
const UNLOCK_TTL_SECONDS = 3600;

function sign(payload: string): string {
	return crypto
		.createHmac('sha256', SESSION_SECRET ?? '')
		.update(payload)
		.digest('base64url');
}

export function signShareUnlockCookie(
	shareId: string,
	tokenHash: string,
	passwordHash: string
): string {
	const exp = Math.floor(Date.now() / 1000) + UNLOCK_TTL_SECONDS;
	const payload = `${shareId}:${tokenHash}:${passwordHash}:${exp}`;
	return `${exp}.${sign(payload)}`;
}

export function verifyShareUnlockCookie(
	cookieVal: string | undefined,
	shareId: string,
	tokenHash: string,
	passwordHash: string
): boolean {
	if (!cookieVal) return false;
	const dot = cookieVal.indexOf('.');
	if (dot <= 0) return false;
	const exp = Number(cookieVal.slice(0, dot));
	if (!Number.isFinite(exp) || Math.floor(Date.now() / 1000) > exp) return false;
	const expected = sign(`${shareId}:${tokenHash}:${passwordHash}:${exp}`);
	const a = Buffer.from(cookieVal.slice(dot + 1), 'utf8');
	const b = Buffer.from(expected, 'utf8');
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}
