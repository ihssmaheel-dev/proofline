import crypto from 'node:crypto';

export function sha256Hex(value: string): string {
	return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function randomToken(byteLength = 32): string {
	return crypto.randomBytes(byteLength).toString('base64url');
}

export function hashPasscode(passcode: string): string {
	const salt = crypto.randomBytes(16).toString('hex');
	const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
	return `scrypt$${salt}$${derived}`;
}

export function isSecureRequest(url: URL, request?: Request): boolean {
	if (url.protocol === 'https:') return true;
	const forwardedProto = request?.headers
		.get('x-forwarded-proto')
		?.split(',')[0]
		?.trim()
		.toLowerCase();
	return forwardedProto === 'https';
}

export function verifyPasscode(passcode: string, storedHash: string): boolean {
	if (!passcode) return false;
	const parts = storedHash.split('$');
	if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
	const [, salt, hexDigest] = parts;
	if (!salt || !hexDigest || hexDigest.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hexDigest)) {
		return false;
	}
	const expected = Buffer.from(hexDigest, 'hex');
	if (expected.length === 0) return false;
	const actual = crypto.scryptSync(passcode, salt, expected.length);
	if (actual.length !== expected.length) return false;
	return crypto.timingSafeEqual(actual, expected);
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
	const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
	const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
	return crypto.timingSafeEqual(digestA, digestB);
}

export function pkceChallengeS256(verifier: string): string {
	return crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
}
