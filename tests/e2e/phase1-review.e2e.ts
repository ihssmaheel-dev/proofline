import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createDbClient, ensurePragmas } from '../../src/lib/server/db/client';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { seedFictionalWorkspace } from '../../src/lib/server/db/seed';

const SCREENSHOT_DIR = path.resolve(process.env.SCREENSHOT_OUT_DIR || '.screenshots');

test.beforeAll(async () => {
	fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
	const db = createDbClient({ url: 'file:.e2e-test.db' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	await seedFictionalWorkspace(db, {
		email: 'alex.mercer@example.test',
		name: 'Alex Mercer'
	});
});

test('Phase 1 visual + accessibility inspection across light/dark and 1440/390 viewports', async ({
	page
}) => {
	// 1. Unauthenticated redirect check
	await page.goto('/today');
	await expect(page).toHaveURL(/\/login/);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-login-1440-light.png') });

	// 2. Authenticate with owner passcode
	await page.getByLabel('Owner passcode').fill('proofline-e2e-passcode');
	await page.getByRole('button', { name: 'Sign in to Proofline' }).click();
	await expect(page).toHaveURL(/\/today/);
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('heading', { name: 'Your next move' })).toBeVisible();

	// 3. Desktop 1440x900 Light Mode — Today + axe check
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-today-1440-light.png') });
	const axeToday = await new AxeBuilder({ page }).analyze();
	expect(axeToday.violations).toEqual([]);

	// 4. Desktop 1440x900 Light Mode — Opportunities + Detail Drawer
	await page.goto('/opportunities');
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('heading', { name: 'Opportunities' })).toBeVisible();
	await page.getByRole('button', { name: 'Inspect' }).first().click();
	await expect(page.getByRole('heading', { name: 'Why it fits' })).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-opportunities-1440-light.png') });

	// 5. Switch to Dark Mode via Account menu and capture Opportunities + Today
	await page.getByRole('button', { name: 'Close detail drawer' }).click();
	await page.getByRole('button', { name: /Account and appearance menu/i }).click();
	await page.getByRole('menuitem', { name: 'Dark theme' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.goto('/today');
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-today-1440-dark.png') });
	const axeDark = await new AxeBuilder({ page }).analyze();
	expect(axeDark.violations).toEqual([]);

	// 6. Mobile 390x844 — Today & Opportunities (no horizontal overflow)
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/today');
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
	const hasOverflowToday = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(hasOverflowToday).toBe(false);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-today-390-dark.png') });

	await page.goto('/opportunities');
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
	const hasOverflowOpp = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(hasOverflowOpp).toBe(false);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'phase1-opportunities-390-dark.png') });
});
