import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDbClient, ensurePragmas } from '../../src/lib/server/db/client';

test.beforeAll(async () => {
	const db = createDbClient({ url: 'file:.e2e-test.db' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
});

async function waitHydrated(page: import('@playwright/test').Page) {
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 60_000 });
}

async function signIn(page: import('@playwright/test').Page) {
	await page.goto('/login');
	await page.getByLabel('Owner passcode').fill('proofline-e2e-passcode');
	await page.getByRole('button', { name: 'Sign in to Proofline' }).click();
	await expect(page).toHaveURL(/\/today/, { timeout: 60_000 });
	await waitHydrated(page);
}

test('resume builder: create, edit, autosave, PDF, share passcode flow', async ({ page }) => {
	test.setTimeout(150_000);
	await page.setViewportSize({ width: 1440, height: 900 });
	page.on('pageerror', (err) => console.log('PAGEERROR', err.message));
	await signIn(page);

	// Library
	await page.goto('/resumes');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Resumes', exact: true })).toBeVisible();
	const results = await new AxeBuilder({ page }).analyze();
	const blocking = results.violations.filter(
		(v) => v.impact === 'serious' || v.impact === 'critical'
	);
	expect(blocking).toEqual([]);

	// Create blank -> studio
	await page
		.getByRole('button', { name: /New Resume/ })
		.first()
		.click();
	await expect(page).toHaveURL(/\/resumes\/[\w-]+$/, { timeout: 15_000 });
	const resumeId = page.url().split('/').pop()!;

	await page.getByLabel('Full Name').fill('Alex Mercer');
	await page.getByLabel('Role or Headline').fill('Staff Engineer');
	await page
		.getByPlaceholder('Write a short overview of your background and strengths...')
		.fill('Staff engineer building **reliable** workflow platforms.');

	// Autosave persists (v1 -> v2) and survives reload
	await expect(page.getByText(/Saved · v2/)).toBeVisible({ timeout: 15_000 });
	await page.reload();
	await waitHydrated(page);
	await expect(page.getByLabel('Full Name')).toHaveValue('Alex Mercer');
	await expect(page.getByLabel('Role or Headline')).toHaveValue('Staff Engineer');
	await page.screenshot({ path: '.screenshots/resumes-studio-1440.png' });

	// PDF download uses the "Name - Role.pdf" filename
	const downloadPromise = page.waitForEvent('download', { timeout: 60_000 });
	await page.getByRole('button', { name: /Download PDF/ }).click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toContain('Alex Mercer');
	expect(download.suggestedFilename()).toContain('Staff Engineer.pdf');

	// Library card shows the resume
	await page.goto('/resumes');
	await expect(page.getByText('Alex Mercer · Staff Engineer').first()).toBeVisible();
	await expect(page.locator('.resume-paper').first()).toContainText('Alex Mercer', {
		timeout: 15_000
	});
	await page.screenshot({ path: '.screenshots/resumes-library-1440.png' });

	// Passcode-protected share via API (same session cookies)
	const shareRes = await page.request.post(`/api/v1/resumes/${resumeId}/shares`, {
		data: { label: 'E2E Recruiter Link', expiryDays: 7, passcode: 'e2e-share-pass' }
	});
	expect(shareRes.ok()).toBeTruthy();
	const { shareUrl } = (await shareRes.json()) as { shareUrl: string };
	const token = shareUrl.split('/s/')[1];
	expect(token).toBeTruthy();

	await page.goto(`/s/${token}`);
	await expect(page.getByText('This resume is passcode-protected')).toBeVisible();
	await page.getByLabel('Passcode').fill('wrong-passcode');
	await page.getByRole('button', { name: /Unlock resume/ }).click();
	await expect(page.getByText('Incorrect passcode')).toBeVisible({ timeout: 10_000 });

	await page.getByLabel('Passcode').fill('e2e-share-pass');
	await page.getByRole('button', { name: /Unlock resume/ }).click();
	await expect(page.locator('.resume-paper')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('.resume-paper')).toContainText('Alex Mercer');

	// Revoked share no longer serves content (checked via title-only state via API revoke)
	const sharesRes = await page.request.get(`/api/v1/resumes/${resumeId}/shares`);
	const { shares } = (await sharesRes.json()) as { shares: Array<{ id: string }> };
	await page.request.patch(`/api/v1/resumes/${resumeId}/shares`, {
		data: { shareId: shares[0].id, revoked: true }
	});
	await page.goto(`/s/${token}`);
	await expect(page.getByText('This link was turned off')).toBeVisible();
});
