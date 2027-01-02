export interface RuntimeEnvSnapshot {
	isDev: boolean;
	isVitest: boolean;
	nodeEnv?: string;
	vercel?: string;
	vercelEnv?: string;
	databaseUrl: string;
	appBaseUrl?: string;
	ownerEmail: string;
	allowLocalLogin: boolean;
	ownerPasscode?: string;
	ownerPasscodeHash?: string;
	oauthProvider?: string;
	oauthClientId?: string;
	oauthClientSecret?: string;
}

let validatedProductionEnv = false;

export function isDeployedProductionRuntime(
	input: Pick<
		RuntimeEnvSnapshot,
		'isDev' | 'isVitest' | 'nodeEnv' | 'vercel' | 'vercelEnv' | 'appBaseUrl'
	> = {
		isDev: process.env.NODE_ENV === 'development',
		isVitest: process.env.VITEST === 'true',
		nodeEnv: process.env.NODE_ENV,
		vercel: process.env.VERCEL,
		vercelEnv: process.env.VERCEL_ENV
	}
): boolean {
	if (input.isDev || input.isVitest) return false;
	if (input.vercelEnv === 'production') return true;
	if (input.vercel === '1' && input.vercelEnv !== 'preview') return true;
	if (
		input.appBaseUrl &&
		!input.appBaseUrl.includes('127.0.0.1') &&
		!input.appBaseUrl.includes('localhost') &&
		input.nodeEnv === 'production'
	) {
		return true;
	}
	return false;
}

export function isTestJwksAllowed(): boolean {
	return !isDeployedProductionRuntime({
		isDev: process.env.NODE_ENV === 'development',
		isVitest: process.env.VITEST === 'true',
		nodeEnv: process.env.NODE_ENV,
		vercel: process.env.VERCEL,
		vercelEnv: process.env.VERCEL_ENV
	});
}

export function validateProductionRuntimeEnv(snapshot: RuntimeEnvSnapshot): string[] {
	if (snapshot.isDev || snapshot.isVitest) {
		return [];
	}

	const issues: string[] = [];

	// Always reject well-known .env.example placeholder defaults in non-dev runtimes
	if (snapshot.ownerEmail.trim().toLowerCase() === 'owner@example.invalid') {
		issues.push('OWNER_EMAIL must not use the example placeholder in production builds.');
	}
	if (snapshot.ownerPasscode === 'dev-passcode-change-me') {
		issues.push('OWNER_PASSCODE must not use the insecure example passcode.');
	}

	if (isDeployedProductionRuntime(snapshot)) {
		if (!snapshot.databaseUrl || snapshot.databaseUrl.trim().startsWith('file:')) {
			issues.push('DATABASE_URL must point to persistent remote libSQL/Turso in production.');
		}
		if (!snapshot.appBaseUrl || !snapshot.appBaseUrl.startsWith('https://')) {
			issues.push('APP_BASE_URL must be configured with https:// in production.');
		}
		if (snapshot.allowLocalLogin) {
			if (!snapshot.ownerPasscodeHash) {
				issues.push('Production local login requires OWNER_PASSCODE_HASH (scrypt).');
			}
			if (snapshot.ownerPasscode) {
				issues.push('Remove plaintext OWNER_PASSCODE in production when ALLOW_LOCAL_LOGIN=true.');
			}
		} else if (!snapshot.oauthProvider || !snapshot.oauthClientId || !snapshot.oauthClientSecret) {
			issues.push(
				'Configure OAuth (OAUTH_PROVIDER/CLIENT_ID/CLIENT_SECRET) when local login is off.'
			);
		}
	}

	return issues;
}

export function assertProductionRuntimeEnv(snapshot: RuntimeEnvSnapshot): void {
	if (validatedProductionEnv || snapshot.isDev || snapshot.isVitest) {
		return;
	}
	const issues = validateProductionRuntimeEnv(snapshot);
	if (issues.length > 0) {
		throw new Error(`Invalid production environment configuration: ${issues.join(' ')}`);
	}
	validatedProductionEnv = true;
}
