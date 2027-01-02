import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { seedFictionalWorkspace } from '../../src/lib/server/db/seed';
import { applications, companies, emailEvents, jobs } from '../../src/lib/server/db/schema';

const SCREENSHOT_DIR = path.resolve(process.env.SCREENSHOT_OUT_DIR || '.screenshots');

let db: DbClient;
let ownerId: string;

test.beforeAll(async () => {
	fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
	db = createDbClient({ url: 'file:.e2e-test.db' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	const seeded = await seedFictionalWorkspace(db, {
		email: 'alex.mercer@example.test',
		name: 'Alex Mercer'
	});
	ownerId = seeded.userId;
});

async function waitHydrated(page: import('@playwright/test').Page) {
	await expect(page.locator('[data-hydrated="true"]')).toBeVisible({ timeout: 30_000 });
}

async function signIn(page: import('@playwright/test').Page) {
	await page.goto('/login');
	await page.getByLabel('Owner passcode').fill('proofline-e2e-passcode');
	await page.getByRole('button', { name: 'Sign in to Proofline' }).click();
	await expect(page).toHaveURL(/\/today/, { timeout: 15_000 });
	await waitHydrated(page);
}

test('full workspace workflows: Today, Opportunities, Applications, Contacts, Insights, Settings/Import, and Ctrl+K', async ({
	page
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page);

	// 1. Ctrl+K Command Palette open + Escape close
	await page.keyboard.press('Control+k');
	const searchPaletteInput = page.getByLabel('Global workspace search');
	await expect(searchPaletteInput).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(searchPaletteInput).toBeHidden();

	// 2. Today task completion persists across reload
	const firstCompleteBtn = page.getByRole('button', { name: /^Complete "/ }).first();
	const taskAria = await firstCompleteBtn.getAttribute('aria-label');
	await firstCompleteBtn.click();
	await page.waitForTimeout(300);
	await page.reload();
	if (taskAria) {
		const reopenedTitle = taskAria.replace(/^Complete "/, '').replace(/"$/, '');
		await expect(page.getByRole('button', { name: `Mark "${reopenedTitle}" open` })).toBeVisible();
	}

	// 3. Opportunities filtering, URL persistence, Add modal, Drawer, and Mark as Applied
	await page.goto('/opportunities');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Opportunities' })).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-opportunities-1440-light.png') });

	await page.getByLabel('Filter by country').click();
	await page.getByRole('option', { name: 'Singapore (SG)' }).click();
	await expect(page).toHaveURL(/country=SG/);
	await page.reload();
	await waitHydrated(page);
	await expect(page).toHaveURL(/country=SG/);
	await page.getByRole('button', { name: 'Clear filters' }).click();

	await page.getByRole('button', { name: 'Add opportunity' }).first().click();
	await page.getByLabel('Company').fill('Meridian Cloud Labs');
	await page.getByLabel('Role title').fill('Principal Full Stack Engineer');
	await page.getByLabel('Country (ISO)').fill('NL');
	await page.getByLabel('City').fill('Amsterdam');
	await page.getByLabel('Official posting URL').fill('https://careers.example.test/meridian/nl-1');
	await page.getByLabel('Visa evidence category').click();
	await page.getByRole('option', { name: 'Role-level sponsorship confirmed' }).click();
	await page
		.getByLabel('Visa evidence snippet')
		.fill('Confirmed NL HSM visa sponsor on careers portal');
	await page.getByLabel('Technical stack').fill('TypeScript, React, Next.js, Node.js, PostgreSQL');
	await page.getByLabel('Posted date').fill('2026-12-28');
	await page.getByRole('button', { name: 'Create opportunity' }).click();
	await expect(page.locator('tr', { hasText: 'Meridian Cloud Labs' })).toBeVisible();

	// Inspect newly created opportunity and mark as applied
	await page
		.locator('tr', { hasText: 'Meridian Cloud Labs' })
		.getByRole('button', { name: 'Inspect' })
		.click();
	await expect(page.getByRole('button', { name: 'Mark as applied' })).toBeVisible();
	await page.getByRole('button', { name: 'Mark as applied' }).click();
	await expect(page.getByRole('button', { name: 'Record application' })).toBeDisabled();
	await page.getByLabel(/I confirm I personally submitted/i).check();
	await expect(page.getByRole('button', { name: 'Record application' })).toBeEnabled();
	await page.getByRole('button', { name: 'Record application' }).click();
	await expect(page.getByRole('link', { name: /Open application/i })).toBeVisible();

	// 4. Applications Table -> Board -> Calendar -> Detail + Interview + Offer
	await page.goto('/applications');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Applications' })).toBeVisible();
	await expect(page.locator('tr', { hasText: 'Meridian Cloud Labs' })).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-applications-1440-light.png') });
	const axeApps = await new AxeBuilder({ page }).analyze();
	expect(axeApps.violations).toEqual([]);

	await page.getByRole('link', { name: 'Board' }).click();
	await expect(page).toHaveURL(/view=board/);
	await expect(page.getByRole('region', { name: 'Applied stage column' })).toBeVisible();
	await page.screenshot({
		path: path.join(SCREENSHOT_DIR, 'momentum-applications-board-1440.png')
	});
	await page.getByRole('link', { name: 'Calendar' }).click();
	await expect(page).toHaveURL(/view=calendar/);
	await expect(page.getByText('Selected Day Agenda')).toBeVisible();
	await page.waitForTimeout(150);
	await page.screenshot({
		path: path.join(SCREENSHOT_DIR, 'momentum-applications-calendar-1440.png')
	});
	await page.getByRole('link', { name: 'List' }).click();
	await expect(page.getByRole('table')).toBeVisible();

	await page
		.locator('tr', { hasText: 'Harborline Systems' })
		.getByRole('link', { name: /AI Integration Engineer/i })
		.click();
	await expect(page).toHaveURL(/\/applications\//);
	await expect(page.getByRole('heading', { name: /AI Integration Engineer/i })).toBeVisible();

	await page.getByRole('button', { name: 'Schedule' }).click();
	await page.getByLabel('Round label').fill('System Design & Async Architecture');
	await page.getByRole('button', { name: 'Save interview' }).click();
	await expect(page.getByText('System Design & Async Architecture', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Record offer' }).click();
	await page.getByLabel('Annual base').fill('150000');
	await page.getByLabel('Annual bonus').fill('20000');
	await page.getByRole('button', { name: 'Save offer' }).click();
	await expect(page.getByText(/170,000/)).toBeVisible();

	await page.screenshot({
		path: path.join(SCREENSHOT_DIR, 'full-application-detail-1440-light.png')
	});

	// Verify Daily Preparation in main sidebar & Import & Reconcile nested under Settings
	const primarySidebar = page.getByRole('navigation', { name: 'Primary navigation' });
	await expect(primarySidebar.getByRole('link', { name: /Daily Preparation/i })).toBeVisible();
	await expect(primarySidebar.getByRole('link', { name: /^Settings/ })).toBeVisible();
	await expect(primarySidebar.getByRole('link', { name: /Import & Reconcile/i })).toHaveCount(0);

	// 5. Contacts (DataTable), Agencies (DataTable) & Insights checks + screenshots
	await page.goto('/contacts');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Contacts & Target Companies' })).toBeVisible();
	await expect(page.getByRole('table')).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-contacts-1440-light.png') });
	const axeContacts = await new AxeBuilder({ page }).analyze();
	expect(axeContacts.violations).toEqual([]);

	await page.getByRole('link', { name: /Company Watchlist/i }).click();
	await expect(page).toHaveURL(/tab=companies/);
	await expect(page.getByRole('link', { name: /Company Watchlist/i })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('table')).toBeVisible();
	await page.screenshot({
		path: path.join(SCREENSHOT_DIR, 'full-contacts-watchlist-1440-light.png')
	});
	const axeWatchlist = await new AxeBuilder({ page }).analyze();
	expect(axeWatchlist.violations).toEqual([]);

	await page.getByRole('link', { name: /Agencies & References/i }).click();
	await expect(page).toHaveURL(/tab=agencies/);
	await expect(page.getByRole('link', { name: /Agencies & References/i })).toHaveAttribute(
		'aria-current',
		'page'
	);
	await expect(page.getByRole('table')).toBeVisible();
	await page.screenshot({
		path: path.join(SCREENSHOT_DIR, 'full-contacts-agencies-1440-light.png')
	});
	const axeAgencies = await new AxeBuilder({ page }).analyze();
	expect(axeAgencies.violations).toEqual([]);

	await page.goto('/insights');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Insights & Career Evidence' })).toBeVisible();
	await expect(page.getByText(/Cohort denominator:/)).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-insights-1440-light.png') });
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'momentum-insights-1440-light.png') });
	await page.getByRole('button', { name: 'Data' }).first().click();
	await expect(page.getByText('Week start (ISO)')).toBeVisible();
	await page.getByRole('button', { name: 'Chart' }).first().click();

	// Test range selector & collapsible Data & Audit Operations + Evidence lifecycle
	await page
		.getByRole('navigation', { name: 'Date range selector' })
		.getByRole('link', { name: '90d' })
		.click();
	await expect(page).toHaveURL(/range=90d/);
	await page
		.getByRole('navigation', { name: 'Date range selector' })
		.getByRole('link', { name: '30d' })
		.click();
	await expect(page).toHaveURL(/\/insights$/);

	await page.locator('#audit summary').click();
	await expect(page.getByText('Recent Sync & Review Status')).toBeVisible();

	await page.getByRole('button', { name: 'Add career evidence' }).click();
	await page.getByRole('textbox', { name: /Organization or Project/i }).fill('Platform Infra Team');
	await page.getByRole('textbox', { name: /Title/i }).fill('Deterministic WebSocket Backpressure');
	await page
		.getByRole('textbox', { name: /Summary/i })
		.fill('Bounded consumer queues and added adaptive batching under burst load.');
	await page.getByRole('button', { name: 'Save evidence' }).click();
	await expect(page.getByText('Deterministic WebSocket Backpressure').first()).toBeVisible();
	await page
		.getByRole('button', { name: 'Delete Deterministic WebSocket Backpressure' })
		.first()
		.click();
	await expect(page.getByText('Deterministic WebSocket Backpressure')).toHaveCount(0);

	const axeInsights = await new AxeBuilder({ page }).analyze();
	expect(axeInsights.violations).toEqual([]);

	// Capture Insights across 390/320 Light & 1440/390 Dark
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(200);
	const offenders390Light = await page.evaluate(() => {
		const vw = window.innerWidth;
		if (document.documentElement.scrollWidth <= vw) return [];
		return Array.from(document.querySelectorAll('*'))
			.filter((el) => el.getBoundingClientRect().right > vw + 1)
			.slice(0, 8)
			.map(
				(el) =>
					`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (${Math.round(el.getBoundingClientRect().right)}>${vw})`
			);
	});
	expect(offenders390Light).toEqual([]);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'momentum-insights-390-light.png') });

	await page.setViewportSize({ width: 320, height: 700 });
	await page.waitForTimeout(200);
	const offenders320Light = await page.evaluate(() => {
		const vw = window.innerWidth;
		if (document.documentElement.scrollWidth <= vw) return [];
		return Array.from(document.querySelectorAll('*'))
			.filter((el) => el.getBoundingClientRect().right > vw + 1)
			.slice(0, 8)
			.map(
				(el) =>
					`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (${Math.round(el.getBoundingClientRect().right)}>${vw})`
			);
	});
	expect(offenders320Light).toEqual([]);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'momentum-insights-320-light.png') });

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('button', { name: /Account and appearance menu/i }).click();
	await page.getByRole('menuitem', { name: 'Dark theme' }).click();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.waitForTimeout(200);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'momentum-insights-1440-dark.png') });
	const axeInsightsDark = await new AxeBuilder({ page }).analyze();
	expect(axeInsightsDark.violations).toEqual([]);

	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(200);
	await expect(
		page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
	).resolves.toBe(true);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'momentum-insights-390-dark.png') });

	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('button', { name: /Account and appearance menu/i }).click();
	await page.getByRole('menuitem', { name: 'Light theme' }).click();
	await expect(page.locator('html')).not.toHaveClass(/dark/);

	// 6. Settings (unified in-place tabs): preferences, API & MCP tokens, Import & Reconcile
	await page.goto('/settings');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-settings-top-1440-light.png') });

	// Switch to API & MCP Tokens tab cleanly without header scroll jump
	await page
		.getByRole('navigation', { name: 'Settings categories' })
		.getByRole('link', { name: /API & MCP Tokens/i })
		.click();
	await expect(page).toHaveURL(/\/settings\?tab=tokens/);
	await expect(page.evaluate(() => window.scrollY)).resolves.toBe(0);

	await page.getByLabel(/Token label/i).fill('Playwright Staging CLI');
	await page.getByRole('button', { name: 'Create scoped token' }).click();
	await expect(page.getByText(/One-time token created/)).toBeVisible();
	await expect(page.locator('pre')).toContainText('cs_live_');
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-settings-1440-light.png') });

	await page.reload();
	await waitHydrated(page);
	await expect(page.getByText(/One-time token created/)).toHaveCount(0);
	await page.getByRole('button', { name: 'Revoke' }).first().click();

	await page
		.getByRole('navigation', { name: 'Settings categories' })
		.getByRole('link', { name: /Import & Reconcile/i })
		.click();
	await expect(page).toHaveURL(/\/settings\?tab=import/);
	await expect(page.evaluate(() => window.scrollY)).resolves.toBe(0);
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Safe Import & Reconciliation' })).toBeVisible();
	const csvContent = [
		'Application ID,Company,Job title,Country,Status,Job URL,Applied date,Notes',
		'APP-E2E-1,Helios Vector Labs,Senior Full Stack Engineer,DE,Applied,https://careers.example.test/helios/fs,2026-12-28,"=HYPERLINK(""http://example.test"",""Link"")"'
	].join('\n');
	await page.getByLabel('Sheet / Domain hint (CSV)').fill('Applications');
	await page.getByLabel(/Tracker file/i).setInputFiles({
		name: 'applications-e2e.csv',
		mimeType: 'text/csv',
		buffer: Buffer.from(csvContent, 'utf8')
	});
	await page.getByRole('button', { name: 'Run dry-run preview' }).click();
	await expect(page.getByText('applications-e2e.csv').first()).toBeVisible();
	await page
		.getByLabel(/I downloaded or verified a current JSON backup/i)
		.first()
		.check();
	await page.getByRole('button', { name: 'Commit import run' }).first().click();
	await expect(page.getByText(/Import run committed cleanly/)).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-import-1440-light.png') });

	// 6a. Preparation Bank JSON dry-run preview & commit, Today 4-slot render, /preparation interactive flow, /insights & /settings scopes
	const fictionalBank = {
		schemaVersion: 1,
		scope: 'Fictional E2E 4-slot bank',
		days: [
			{
				day: 1,
				theme: 'Service Reliability',
				interview: [
					{
						id: 'HR-E2E-01',
						category: 'behavioral',
						question: 'Describe handling conflicting priorities before a major release.',
						suggestedAnswer: 'Prioritized blast radius and communicated trade-offs early.',
						followUp: 'What would you adjust next release?'
					},
					{
						id: 'TECH-E2E-01',
						category: 'technical',
						question: 'How do you make retried background jobs idempotent?',
						suggestedAnswer: 'Persist deterministic operation keys with unique constraints.',
						followUp: 'How do you handle payload mismatches?'
					}
				],
				english: {
					id: 'EN-E2E-01',
					minutes: 8,
					task: 'Summarize an outage recovery clearly in 90 seconds.',
					completion: 'Use clear signposting transitions without filler words.'
				},
				coding: {
					id: 'CODE-E2E-01',
					minutes: 15,
					language: 'TypeScript',
					prompt: 'Deduplicate sorted intervals in one pass.',
					examples: '[[1,3],[2,6]] -> [[1,6]]',
					rule: 'Compare current interval end against next interval start.'
				}
			}
		]
	};

	await page.locator('#prep-bank-file').setInputFiles({
		name: 'fictional-prep-bank.json',
		mimeType: 'application/json',
		buffer: Buffer.from(JSON.stringify(fictionalBank), 'utf8')
	});
	await page.getByRole('button', { name: 'Preview preparation bank' }).click();
	await expect(page.getByText('fictional-prep-bank.json')).toBeVisible();
	await expect(page.getByText(/\+4 new/)).toBeVisible();
	await page.getByLabel(/I verified a current backup and want to commit/i).check();
	await page.getByRole('button', { name: 'Commit bank import' }).click();
	await expect(page.getByText(/Preparation bank committed cleanly/)).toBeVisible();

	await page.goto('/today');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: 'Daily Preparation' })).toBeVisible();
	await expect(
		page.getByText('Describe handling conflicting priorities before a major release.')
	).toBeVisible();
	await expect(page.getByText(/PostgreSQL query tuning/)).toHaveCount(0);

	// Test career action completion & undo on /today when an open task exists
	const openTaskBtn = page.getByRole('button', { name: /^Complete "/ }).first();
	if ((await openTaskBtn.count()) > 0) {
		await openTaskBtn.click();
		const firstUndoBtn = page.getByRole('button', { name: /^Mark ".*" open$/ }).first();
		await expect(firstUndoBtn).toBeVisible();
		await firstUndoBtn.click();
		await expect(page.getByRole('button', { name: /^Complete "/ }).first()).toBeVisible();
	}

	// Navigate from Today into /preparation with HR-E2E-01 expanded cleanly
	await page
		.locator('section[aria-labelledby="today-prep-heading"]')
		.getByRole('link', { name: 'Practice' })
		.first()
		.click();
	await expect(page).toHaveURL(/\/preparation\?item=HR-E2E-01/);
	await waitHydrated(page);
	await expect(
		page.getByText('Prioritized blast radius and communicated trade-offs early.')
	).toBeVisible();

	// 1-click mark as read right from the answer bar
	await page.getByRole('button', { name: 'I read this' }).click();
	await expect(page.getByText(/Marked as read/)).toBeVisible();

	// Add a custom daily preparation category and add a custom Q&A inside it
	await page.getByRole('button', { name: 'Add category' }).click();
	await page.getByLabel(/Category name/i).fill('System Design');
	await page.getByRole('button', { name: 'Create category' }).click();
	await expect(
		page.getByRole('navigation', { name: 'Preparation categories' }).getByRole('link', {
			name: 'System Design'
		})
	).toBeVisible();

	await page.getByRole('button', { name: /Add Q&A/i }).click();
	await page.getByLabel('Preparation category').click();
	await page.getByRole('option', { name: 'System Design' }).click();
	await page.getByLabel(/Question \/ Prompt/i).fill('Design an idempotent webhook relay.');
	await page
		.getByLabel(/Answer \/ Key Notes/i)
		.fill('Deduplicate with unique event key before downstream enqueue.');
	await page.getByRole('button', { name: /Save Q&A/i }).click();
	await expect(page.getByText('Design an idempotent webhook relay.')).toBeVisible();

	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-preparation-1440-light.png') });
	const axePrep = await new AxeBuilder({ page }).analyze();
	expect(axePrep.violations).toEqual([]);

	await page.goto('/insights');
	await waitHydrated(page);
	await expect(page.getByRole('heading', { name: /Preparation Practice Metrics/i })).toBeVisible();

	await page.goto('/settings?tab=tokens');
	await waitHydrated(page);
	await expect(page.getByText('prep:read', { exact: true })).toBeVisible();
	await expect(page.getByText('prep:write', { exact: true })).toBeVisible();

	// 6b. PWA manifest & service worker endpoints serve cleanly without trapping private APIs
	const manifestRes = await page.request.get('/manifest.webmanifest');
	expect(manifestRes.status()).toBe(200);
	const manifestJson = (await manifestRes.json()) as {
		name: string;
		display: string;
		start_url: string;
	};
	expect(manifestJson.display).toBe('standalone');
	expect(manifestJson.start_url).toBe('/today');

	const swRes = await page.request.get('/sw.js');
	expect(swRes.status()).toBe(200);
	expect(await swRes.text()).toContain("url.pathname.startsWith('/api/')");

	// 7. Tablet 768x1024, Laptop 1280x800, Mobile 390x844 layout & Axe check
	for (const vp of [
		{ width: 1280, height: 800 },
		{ width: 768, height: 1024 },
		{ width: 390, height: 844 }
	]) {
		await page.setViewportSize(vp);
		await page.goto('/opportunities');
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth > window.innerWidth
		);
		expect(overflow).toBe(false);
		const axeVp = await new AxeBuilder({ page }).analyze();
		expect(axeVp.violations).toEqual([]);
	}
	const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' });
	await expect(mobileNav).toBeVisible();
	await expect(mobileNav.getByRole('link', { name: 'Roles' })).toBeVisible();
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-opportunities-390-fixed.png') });

	await page.goto('/contacts');
	await waitHydrated(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
		false
	);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-contacts-390-light.png') });

	await page.goto('/settings');
	await waitHydrated(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
		false
	);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-settings-390-light.png') });

	// Mobile /preparation simplified reading list + expand answer + zero overflow + Axe check
	await page.goto('/preparation');
	await waitHydrated(page);
	await page
		.getByRole('button', { name: /View answer/i })
		.first()
		.click();
	expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
		false
	);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'full-preparation-390-light.png') });
	const axePrepMobile = await new AxeBuilder({ page }).analyze();
	expect(axePrepMobile.violations).toEqual([]);
});

test('realistic scale & stress check: 350+ applications, 180+ jobs, 500+ email events paginate and render cleanly', async ({
	page
}) => {
	const nowIso = new Date().toISOString();
	const companyId = crypto.randomUUID();
	await db.insert(companies).values({
		id: companyId,
		userId: ownerId,
		name: 'Hyperion Distributed Systems International Group (Long Stress Name)',
		normalizedName: 'hyperion distributed systems international group long stress name',
		country: 'SG',
		createdAt: nowIso,
		updatedAt: nowIso
	});

	const jobRows = Array.from({ length: 185 }, (_, i) => ({
		id: crypto.randomUUID(),
		userId: ownerId,
		companyId,
		title: `Senior Full Stack TypeScript & Distributed Cloud Systems Engineer Track #${i + 1}`,
		normalizedTitle: `full stack typescript distributed cloud systems engineer track ${i + 1}`,
		country: i % 2 === 0 ? 'SG' : 'NL',
		city: i % 2 === 0 ? 'Singapore' : 'Amsterdam',
		workMode: 'hybrid',
		officialUrl: `https://careers.example.test/hyperion/role-${i + 1}`,
		canonicalUrl: `https://careers.example.test/hyperion/role-${i + 1}`,
		sourceName: 'scale_seed',
		sourceStatus: 'active',
		opportunityStage: 'ready' as const,
		verificationTier: 'verified_official',
		visaCategory: 'explicit_role_sponsor' as const,
		priorityScore: 80 + (i % 20),
		recommendation: 'apply_first',
		createdAt: nowIso,
		updatedAt: nowIso
	}));
	await db.insert(jobs).values(jobRows);

	const appRows = Array.from({ length: 360 }, (_, i) => ({
		id: crypto.randomUUID(),
		userId: ownerId,
		companyId,
		companyNameSnapshot: 'Hyperion Distributed Systems International Group',
		roleTitleSnapshot: `Full Stack TypeScript Engineer Batch #${i + 1}`,
		countrySnapshot: i % 3 === 0 ? 'AE' : 'SG',
		status: 'applied' as const,
		attemptNumber: 1,
		isCurrentAttempt: true,
		appliedDate: '2026-12-20',
		createdAt: nowIso,
		updatedAt: nowIso
	}));
	await db.insert(applications).values(appRows);

	const emailRows = Array.from({ length: 510 }, (_, i) => ({
		id: crypto.randomUUID(),
		userId: ownerId,
		provider: 'gmail',
		accountKey: 'scale_seed',
		messageId: `scale-msg-${i + 1}-${crypto.randomUUID().slice(0, 6)}`,
		happenedAt: nowIso,
		senderMinimized: 'talent@example.test',
		subjectMinimized: `Application status note #${i + 1}`,
		classification: 'confirmation',
		reviewOutcome: 'matched',
		createdAt: nowIso
	}));
	await db.insert(emailEvents).values(emailRows);

	await page.setViewportSize({ width: 1440, height: 900 });
	await signIn(page);

	await page.goto('/opportunities');
	await expect(page.getByText(/Page 1 of/)).toBeVisible();
	const overflowOpp = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(overflowOpp).toBe(false);
	await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scale-opportunities-1440-light.png') });

	await page.goto('/applications');
	await expect(page.getByText(/Page 1 of/)).toBeVisible();
	const overflowApps = await page.evaluate(
		() => document.documentElement.scrollWidth > window.innerWidth
	);
	expect(overflowApps).toBe(false);
});
