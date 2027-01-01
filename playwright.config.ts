import { defineConfig } from '@playwright/test';

const webCommand =
	process.platform === 'win32' && !process.env.FORCE_PREVIEW_E2E
		? 'pnpm exec drizzle-kit migrate && pnpm exec vite dev --host 127.0.0.1 --port 4173 --bypass-lock'
		: 'pnpm exec drizzle-kit migrate && pnpm run build && pnpm exec vite preview --host 127.0.0.1 --port 4173';

export default defineConfig({
	testDir: './tests/e2e',
	testMatch: '**/*.e2e.{ts,js}',
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	timeout: 30_000,
	use: {
		baseURL: 'http://127.0.0.1:4173',
		trace: 'on-first-retry'
	},
	webServer: {
		command: webCommand,
		url: 'http://127.0.0.1:4173/login',
		timeout: 180_000,
		reuseExistingServer: false,
		env: {
			DATABASE_URL: 'file:.e2e-test.db',
			DATABASE_AUTH_TOKEN: '',
			SESSION_SECRET: 'e2e-test-session-secret-0123456789abcdef',
			APP_BASE_URL: 'http://127.0.0.1:4173',
			OWNER_NAME: 'Alex Mercer',
			OWNER_EMAIL: 'alex.mercer@example.test',
			ALLOW_LOCAL_LOGIN: 'true',
			OWNER_PASSCODE: 'proofline-e2e-passcode'
		}
	}
});
