import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	agencyReferences,
	applicationEvents,
	applications,
	careerEvidence,
	contacts,
	emailEvents,
	importRuns,
	interviews,
	jobs,
	offers,
	researchRuns,
	reviewQueue,
	searchStrategy,
	sourceRecordMappings,
	syncRuns,
	userPreferences,
	type ActorType,
	type ApplicationStatus,
	type OpportunityStage,
	type VisaCategory
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { canonicalizeJobUrl, isSafeHttpUrl } from '#lib/utils/url';
import { findOrCreateCompany } from '../domain/companies';
import { DomainError } from '../domain/errors';
import { normalizeRoleTitle } from '../domain/jobs';
import { evaluateJobMatch } from '../domain/scoring';
import { buildWorkspaceJsonBackup } from './exporter';
import {
	cellToText,
	DERIVED_SHEETS_TO_SKIP,
	parseNullableInteger,
	parseSheetObjects,
	parseSpreadsheetDateField,
	pickField,
	pickOptionalText,
	pickText
} from './headers';

export interface SheetDryRunSummary {
	sheetName: string;
	targetDomain: string;
	headerRowNumber: number;
	totalRows: number;
	newCount: number;
	updatedCount: number;
	unchangedCount: number;
	reviewCount: number;
	formulaWarnings: number;
	unsafeUrlWarnings: number;
	nullDatesCount: number;
	warnings: string[];
}

export interface ImportDryRunReport {
	importRunId: string;
	sourceName: string;
	sourceFormat: string;
	checksum: string;
	skippedDerivedSheets: string[];
	unrecognizedSheets: string[];
	sheets: SheetDryRunSummary[];
	totals: {
		totalRows: number;
		newCount: number;
		updatedCount: number;
		unchangedCount: number;
		reviewCount: number;
		formulaWarnings: number;
		unsafeUrlWarnings: number;
	};
}

function stableRowChecksum(
	sheet: string,
	rowNumber: number,
	fields: Record<string, unknown>
): string {
	return crypto
		.createHash('sha256')
		.update(JSON.stringify({ sheet, rowNumber, fields }))
		.digest('hex');
}

function mapApplicationStatus(raw: unknown): ApplicationStatus {
	const v = cellToText(raw).trim().toLowerCase();
	if (v.includes('accept')) return 'accepted';
	if (v.includes('offer')) return 'offer';
	if (v.includes('interview')) return 'interview';
	if (v.includes('assess') || v.includes('test')) return 'assessment';
	if (v.includes('screen')) return 'screening';
	if (v.includes('reject')) return 'rejected';
	if (v.includes('withdr')) return 'withdrawn';
	if (v.includes('close')) return 'closed';
	if (v.includes('save') || v.includes('draft')) return 'saved';
	return 'applied';
}

function mapVisaCategory(raw: unknown): VisaCategory {
	const v = cellToText(raw).trim().toLowerCase();
	if (!v || v === 'unknown' || v === '-') return 'unknown';
	if (v.includes('not offered') || v.includes('no sponsor') || v === 'no') return 'not_offered';
	if (v.includes('not needed') || v.includes('domestic') || v.includes('eligible'))
		return 'not_needed';
	if (v.includes('relocat')) return 'relocation_only';
	if (v.includes('possible') || v.includes('company')) return 'employer_possible';
	if (v.includes('yes') || v.includes('confirm') || v.includes('sponsor'))
		return 'explicit_role_sponsor';
	return 'unknown';
}

function classifySheet(name: string): {
	domain:
		| 'applications'
		| 'opportunities'
		| 'archive'
		| 'interviews'
		| 'offers'
		| 'companies'
		| 'contacts'
		| 'cv_evidence'
		| 'email_events'
		| 'agencies'
		| 'search_strategy'
		| 'radar_log'
		| 'sync_log'
		| 'setup'
		| 'derived'
		| 'unknown';
	markers: string[];
} {
	const lower = name.trim().toLowerCase();
	if (DERIVED_SHEETS_TO_SKIP.has(lower)) return { domain: 'derived', markers: [] };
	if (lower === 'applications' || lower.includes('application')) {
		return { domain: 'applications', markers: ['Company', 'Job title', 'Status'] };
	}
	if (lower.includes('review') || lower.includes('archive')) {
		return { domain: 'archive', markers: ['Company', 'Role', 'Opportunity ID'] };
	}
	if (lower === 'opportunities' || lower.includes('opportunit')) {
		return { domain: 'opportunities', markers: ['Company', 'Role', 'Opportunity ID'] };
	}
	if (lower.includes('interview')) {
		return { domain: 'interviews', markers: ['Company', 'Round', 'Date'] };
	}
	if (lower.includes('offer')) {
		return { domain: 'offers', markers: ['Company', 'Currency', 'Base'] };
	}
	if (lower.includes('company')) {
		return { domain: 'companies', markers: ['Company', 'Country', 'Careers'] };
	}
	if (lower.includes('recruiter') || lower.includes('contact')) {
		return { domain: 'contacts', markers: ['Name', 'Company', 'Email'] };
	}
	if (lower.includes('cv')) {
		return { domain: 'cv_evidence', markers: ['Title', 'Category', 'Summary'] };
	}
	if (lower.includes('email')) {
		return { domain: 'email_events', markers: ['Message ID', 'Subject', 'Classification'] };
	}
	if (lower.includes('agenc')) {
		return { domain: 'agencies', markers: ['Agency', 'Name', 'Region'] };
	}
	if (lower.includes('strategy')) {
		return { domain: 'search_strategy', markers: ['Key', 'Title', 'Content'] };
	}
	if (lower.includes('radar')) {
		return { domain: 'radar_log', markers: ['Source', 'Query', 'Status'] };
	}
	if (lower.includes('sync')) {
		return { domain: 'sync_log', markers: ['Timestamp', 'Source', 'Status'] };
	}
	if (lower.includes('setup')) {
		return { domain: 'setup', markers: ['Setting', 'Key', 'Value'] };
	}
	return { domain: 'unknown', markers: [] };
}

export async function runImportDryRun(
	db: DbClient,
	userId: string,
	params: {
		sourceName: string;
		sourceFormat: 'xlsx' | 'csv' | 'json';
		sheets: Record<string, unknown[][]>;
	}
): Promise<ImportDryRunReport> {
	const rawSerialized = JSON.stringify(params.sheets);
	const checksum = crypto.createHash('sha256').update(rawSerialized).digest('hex');

	const existingMappings = await db
		.select()
		.from(sourceRecordMappings)
		.where(eq(sourceRecordMappings.userId, userId));

	const mappingByKey = new Map<string, (typeof existingMappings)[number]>();
	for (const m of existingMappings) {
		if (m.legacyId) {
			mappingByKey.set(`${m.sourceSheet}::${m.legacyId}`, m);
		}
	}

	const skippedDerivedSheets: string[] = [];
	const unrecognizedSheets: string[] = [];
	const sheetSummaries: SheetDryRunSummary[] = [];

	for (const [sheetName, matrix] of Object.entries(params.sheets)) {
		const classified = classifySheet(sheetName);
		if (classified.domain === 'derived') {
			skippedDerivedSheets.push(sheetName);
			continue;
		}
		if (classified.domain === 'unknown') {
			unrecognizedSheets.push(sheetName);
			continue;
		}

		const parsed = parseSheetObjects(matrix, sheetName, classified.markers);
		let newCount = 0;
		let updatedCount = 0;
		let unchangedCount = 0;
		let reviewCount = 0;
		let formulaWarnings = 0;
		let unsafeUrlWarnings = 0;
		let nullDatesCount = 0;
		const warnings: string[] = [];

		for (const rec of parsed.records) {
			if (rec.formulasDetected.length > 0) {
				formulaWarnings += 1;
				if (warnings.length < 15) {
					warnings.push(
						`Row ${rec.rowNumber}: formula string preserved safely (${rec.formulasDetected.join(', ')})`
					);
				}
			}

			const urlText = pickText(rec.fields, [
				'Job URL',
				'Job / application URL',
				'Additional source URL',
				'Careers URL',
				'Website'
			]);
			if (urlText && !isSafeHttpUrl(urlText)) {
				unsafeUrlWarnings += 1;
				if (warnings.length < 15) {
					warnings.push(
						`Row ${rec.rowNumber}: unsafe or non-HTTP URL skipped (${urlText.slice(0, 40)})`
					);
				}
			}

			const dateField = pickField(rec.fields, [
				'Applied date',
				'Research date',
				'Date',
				'Offer date'
			]);
			if (dateField) {
				const parsedDate = parseSpreadsheetDateField(dateField);
				if (parsedDate.warning && warnings.length < 15) {
					warnings.push(`Row ${rec.rowNumber}: ${parsedDate.warning}`);
				}
				if (!parsedDate.isoDate) nullDatesCount += 1;
			} else {
				nullDatesCount += 1;
			}

			const legacyIdRaw = pickText(rec.fields, [
				'Application ID',
				'Opportunity ID',
				'Message ID',
				'ID',
				'Key'
			]);
			const rowChecksum = stableRowChecksum(sheetName, rec.rowNumber, rec.fields);
			const legacyId = legacyIdRaw
				? legacyIdRaw
				: `mig-${classified.domain}-${rowChecksum.slice(0, 12)}`;

			if (
				!legacyIdRaw &&
				(classified.domain === 'applications' || classified.domain === 'opportunities')
			) {
				reviewCount += 1;
			}

			const prev = mappingByKey.get(`${sheetName}::${legacyId}`);
			if (!prev) {
				newCount += 1;
			} else if (prev.rowChecksum === rowChecksum) {
				unchangedCount += 1;
			} else {
				updatedCount += 1;
			}
		}

		sheetSummaries.push({
			sheetName,
			targetDomain: classified.domain,
			headerRowNumber: parsed.headerRowNumber,
			totalRows: parsed.records.length,
			newCount,
			updatedCount,
			unchangedCount,
			reviewCount,
			formulaWarnings,
			unsafeUrlWarnings,
			nullDatesCount,
			warnings
		});
	}

	const totals = {
		totalRows: sheetSummaries.reduce((s, x) => s + x.totalRows, 0),
		newCount: sheetSummaries.reduce((s, x) => s + x.newCount, 0),
		updatedCount: sheetSummaries.reduce((s, x) => s + x.updatedCount, 0),
		unchangedCount: sheetSummaries.reduce((s, x) => s + x.unchangedCount, 0),
		reviewCount: sheetSummaries.reduce((s, x) => s + x.reviewCount, 0),
		formulaWarnings: sheetSummaries.reduce((s, x) => s + x.formulaWarnings, 0),
		unsafeUrlWarnings: sheetSummaries.reduce((s, x) => s + x.unsafeUrlWarnings, 0)
	};

	const importRunId = crypto.randomUUID();
	const report: ImportDryRunReport = {
		importRunId,
		sourceName: params.sourceName,
		sourceFormat: params.sourceFormat,
		checksum,
		skippedDerivedSheets,
		unrecognizedSheets,
		sheets: sheetSummaries,
		totals
	};

	await db.insert(importRuns).values({
		id: importRunId,
		userId,
		sourceName: params.sourceName,
		sourceFormat: params.sourceFormat,
		checksum,
		status: 'dry_run',
		dryRunReportJson: JSON.stringify({ report, rawSheets: params.sheets }),
		totalRows: totals.totalRows,
		createdCount: totals.newCount,
		updatedCount: totals.updatedCount,
		unchangedCount: totals.unchangedCount,
		conflictCount: totals.reviewCount,
		errorCount: 0
	});

	return report;
}

export async function commitImportRun(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	importRunId: string,
	options: { backupConfirmed: boolean }
) {
	if (!options.backupConfirmed) {
		throw new DomainError(
			'VALIDATION',
			'Explicit owner confirmation backupConfirmed=true is required before production import commit.'
		);
	}

	const run = (
		await db
			.select()
			.from(importRuns)
			.where(and(eq(importRuns.id, importRunId), eq(importRuns.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!run) throw new DomainError('NOT_FOUND', 'Import run not found.');
	if (run.status === 'committed') {
		return {
			alreadyCommitted: true,
			importRunId: run.id,
			committedAt: run.committedAt,
			report: (JSON.parse(run.dryRunReportJson) as { report: ImportDryRunReport }).report
		};
	}

	// Pre-commit automated JSON backup checksum
	const backupPayload = await buildWorkspaceJsonBackup(db, actor.userId);
	const backupExportId = `bak-${crypto
		.createHash('sha256')
		.update(JSON.stringify(backupPayload))
		.digest('hex')
		.slice(0, 16)}`;

	const stored = JSON.parse(run.dryRunReportJson) as {
		report: ImportDryRunReport;
		rawSheets: Record<string, unknown[][]>;
	};

	let createdTotal = 0;
	let updatedTotal = 0;
	let unchangedTotal = 0;
	let reviewTotal = 0;
	const nowIso = new Date().toISOString();

	const upsertMapping = async (
		tx: DbClient,
		params: {
			sheetName: string;
			legacyId: string;
			rowNumber: number;
			rowChecksum: string;
			entityType: string;
			entityId: string;
			rawFields: Record<string, unknown>;
		}
	) => {
		const existing = (
			await tx
				.select()
				.from(sourceRecordMappings)
				.where(
					and(
						eq(sourceRecordMappings.userId, actor.userId),
						eq(sourceRecordMappings.sourceSheet, params.sheetName),
						eq(sourceRecordMappings.legacyId, params.legacyId)
					)
				)
				.limit(1)
		)[0];

		if (existing) {
			await tx
				.update(sourceRecordMappings)
				.set({
					importRunId,
					rowNumber: params.rowNumber,
					rowChecksum: params.rowChecksum,
					entityType: params.entityType,
					entityId: params.entityId,
					rawPayloadJson: JSON.stringify(params.rawFields),
					updatedAt: nowIso
				})
				.where(eq(sourceRecordMappings.id, existing.id));
		} else {
			await tx.insert(sourceRecordMappings).values({
				userId: actor.userId,
				importRunId,
				sourceSheet: params.sheetName,
				legacyId: params.legacyId,
				rowNumber: params.rowNumber,
				rowChecksum: params.rowChecksum,
				entityType: params.entityType,
				entityId: params.entityId,
				rawPayloadJson: JSON.stringify(params.rawFields),
				createdAt: nowIso,
				updatedAt: nowIso
			});
		}
	};

	await db.transaction(async (txRaw) => {
		const tx = txRaw as unknown as DbClient;

		// Process Companies first, then Opportunities & Archive, then Applications, then child tables
		const orderedEntries = Object.entries(stored.rawSheets).sort(([a], [b]) => {
			const order = (name: string) => {
				const d = classifySheet(name).domain;
				if (d === 'setup') return 0;
				if (d === 'companies') return 1;
				if (d === 'opportunities' || d === 'archive') return 2;
				if (d === 'applications') return 3;
				return 4;
			};
			return order(a) - order(b);
		});

		for (const [sheetName, matrix] of orderedEntries) {
			const classified = classifySheet(sheetName);
			if (classified.domain === 'derived' || classified.domain === 'unknown') continue;

			const parsed = parseSheetObjects(matrix, sheetName, classified.markers);
			for (const rec of parsed.records) {
				const rowChecksum = stableRowChecksum(sheetName, rec.rowNumber, rec.fields);
				const explicitLegacyId = pickText(rec.fields, [
					'Application ID',
					'Opportunity ID',
					'Message ID',
					'ID',
					'Key'
				]);
				const legacyId = explicitLegacyId
					? explicitLegacyId
					: `mig-${classified.domain}-${rowChecksum.slice(0, 12)}`;

				const prevMap = (
					await tx
						.select()
						.from(sourceRecordMappings)
						.where(
							and(
								eq(sourceRecordMappings.userId, actor.userId),
								eq(sourceRecordMappings.sourceSheet, sheetName),
								eq(sourceRecordMappings.legacyId, legacyId)
							)
						)
						.limit(1)
				)[0];

				if (prevMap && prevMap.rowChecksum === rowChecksum) {
					unchangedTotal += 1;
					continue;
				}

				if (classified.domain === 'opportunities' || classified.domain === 'archive') {
					const companyName = pickText(rec.fields, ['Company']);
					const roleTitle = pickText(rec.fields, ['Role', 'Job title']);
					if (!companyName || !roleTitle) {
						reviewTotal += 1;
						await tx.insert(reviewQueue).values({
							userId: actor.userId,
							itemType: 'import_ambiguous_opportunity',
							payloadJson: JSON.stringify({
								sheetName,
								rowNumber: rec.rowNumber,
								fields: rec.fields
							}),
							reason: 'Missing company or role title during spreadsheet import.',
							status: 'pending'
						});
						continue;
					}

					const country = pickText(rec.fields, ['Country'], 'UNKNOWN').toUpperCase();
					const rawUrlText = pickText(rec.fields, [
						'Job / application URL',
						'Job URL',
						'Additional source URL'
					]);
					const safeUrl = rawUrlText && isSafeHttpUrl(rawUrlText) ? rawUrlText : null;
					const canonicalUrl = canonicalizeJobUrl(safeUrl);
					const visaCategory = mapVisaCategory(pickField(rec.fields, ['Visa evidence']));
					const importedScore = parseNullableInteger(
						pickField(rec.fields, ['Priority score /100', 'Score'])
					);
					const postedParsed = parseSpreadsheetDateField(
						pickField(rec.fields, ['Posted / freshness'])
					);
					const researchParsed = parseSpreadsheetDateField(
						pickField(rec.fields, ['Research date'])
					);
					const closingParsed = parseSpreadsheetDateField(pickField(rec.fields, ['Closing date']));

					const stage: OpportunityStage =
						classified.domain === 'archive'
							? 'archived'
							: pickText(rec.fields, ['Application stage']).toLowerCase().includes('applied')
								? 'applied'
								: visaCategory === 'unknown'
									? 'verify_first'
									: 'ready';

					const existingJob = (
						await tx
							.select()
							.from(jobs)
							.where(and(eq(jobs.userId, actor.userId), eq(jobs.legacyId, legacyId)))
							.limit(1)
					)[0];

					const assessment = evaluateJobMatch({
						title: roleTitle,
						country,
						city: pickField(rec.fields, ['Location / mode'])
							? String(pickField(rec.fields, ['Location / mode']))
							: null,
						visaCategory,
						sourceStatus: stage === 'archived' ? 'closed' : 'active',
						verificationTier: safeUrl ? 'verified_official' : 'unverified',
						officialUrl: safeUrl,
						postedAt: postedParsed.isoDate,
						technicalFitText: pickField(rec.fields, ['Technical fit'])
							? String(pickField(rec.fields, ['Technical fit']))
							: null
					});

					if (existingJob) {
						await tx
							.update(jobs)
							.set({
								title: roleTitle,
								normalizedTitle: normalizeRoleTitle(roleTitle),
								country,
								officialUrl: safeUrl ?? existingJob.officialUrl,
								canonicalUrl: canonicalUrl ?? existingJob.canonicalUrl,
								visaCategory,
								visaEvidence: pickField(rec.fields, ['Visa evidence'])
									? String(pickField(rec.fields, ['Visa evidence']))
									: existingJob.visaEvidence,
								postedAt: postedParsed.isoDate ?? existingJob.postedAt,
								freshnessText: pickField(rec.fields, ['Posted / freshness'])
									? String(pickField(rec.fields, ['Posted / freshness']))
									: existingJob.freshnessText,
								checkedAt: researchParsed.isoTimestamp ?? existingJob.checkedAt,
								closingAt: closingParsed.isoDate ?? existingJob.closingAt,
								importedScore: importedScore ?? existingJob.importedScore,
								priorityScore: assessment.totalScore,
								recommendation: assessment.recommendation,
								// Preserve human manualNotes!
								version: existingJob.version + 1,
								updatedAt: nowIso
							})
							.where(eq(jobs.id, existingJob.id));

						await upsertMapping(tx, {
							sheetName,
							legacyId,
							rowNumber: rec.rowNumber,
							rowChecksum,
							entityType: 'job',
							entityId: existingJob.id,
							rawFields: rec.fields
						});
						updatedTotal += 1;
					} else {
						const company = await findOrCreateCompany(tx, actor.userId, {
							name: companyName,
							country,
							source: 'sheet_import'
						});
						const jobId = crypto.randomUUID();
						await tx.insert(jobs).values({
							id: jobId,
							userId: actor.userId,
							companyId: company.id,
							legacyId,
							title: roleTitle,
							normalizedTitle: normalizeRoleTitle(roleTitle),
							country,
							city: pickField(rec.fields, ['Location / mode'])
								? String(pickField(rec.fields, ['Location / mode']))
								: null,
							officialUrl: safeUrl,
							canonicalUrl,
							sourceName: pickField(rec.fields, ['Source detail'])
								? String(pickField(rec.fields, ['Source detail']))
								: 'sheet_import',
							sourceStatus: stage === 'archived' ? 'closed' : 'active',
							opportunityStage: stage,
							archiveReason:
								stage === 'archived'
									? pickText(
											rec.fields,
											['Audit outcome', 'Gaps / eligibility / action'],
											'Imported from Review & Archive'
										)
									: null,
							postedAt: postedParsed.isoDate,
							freshnessText: pickField(rec.fields, ['Posted / freshness'])
								? String(pickField(rec.fields, ['Posted / freshness']))
								: null,
							checkedAt: researchParsed.isoTimestamp,
							closingAt: closingParsed.isoDate,
							visaCategory,
							visaEvidence: pickField(rec.fields, ['Visa evidence'])
								? String(pickField(rec.fields, ['Visa evidence']))
								: null,
							technicalFitText: pickField(rec.fields, ['Technical fit'])
								? String(pickField(rec.fields, ['Technical fit']))
								: null,
							whyItFits: pickField(rec.fields, ['Why it fits'])
								? String(pickField(rec.fields, ['Why it fits']))
								: null,
							gapsToConfirm: pickField(rec.fields, ['Gaps / eligibility / action'])
								? String(pickField(rec.fields, ['Gaps / eligibility / action']))
								: null,
							bestEvidenceText: pickField(rec.fields, ['Best evidence to show'])
								? String(pickField(rec.fields, ['Best evidence to show']))
								: null,
							importedScore,
							priorityScore: assessment.totalScore,
							recommendation: assessment.recommendation,
							manualNotes: pickField(rec.fields, ['Personal notes'])
								? String(pickField(rec.fields, ['Personal notes']))
								: null,
							createdAt: nowIso,
							updatedAt: nowIso
						});

						if (!explicitLegacyId) {
							reviewTotal += 1;
							await tx.insert(reviewQueue).values({
								userId: actor.userId,
								itemType: 'missing_legacy_id',
								entityId: jobId,
								payloadJson: JSON.stringify({
									sheetName,
									rowNumber: rec.rowNumber,
									assignedLegacyId: legacyId
								}),
								reason: 'Source row lacked Opportunity ID; deterministic migration ID assigned.',
								status: 'pending'
							});
						}

						await upsertMapping(tx, {
							sheetName,
							legacyId,
							rowNumber: rec.rowNumber,
							rowChecksum,
							entityType: 'job',
							entityId: jobId,
							rawFields: rec.fields
						});
						createdTotal += 1;
					}
					continue;
				}

				if (classified.domain === 'applications') {
					const companyName = pickText(rec.fields, ['Company']);
					const roleTitle = pickText(rec.fields, ['Job title', 'Role']);
					if (!companyName || !roleTitle) {
						reviewTotal += 1;
						await tx.insert(reviewQueue).values({
							userId: actor.userId,
							itemType: 'import_ambiguous_application',
							payloadJson: JSON.stringify({
								sheetName,
								rowNumber: rec.rowNumber,
								fields: rec.fields
							}),
							reason:
								'Application row missing exact company or role title; retained in review queue.',
							status: 'pending'
						});
						continue;
					}

					const status = mapApplicationStatus(pickField(rec.fields, ['Status']));
					const appliedParsed = parseSpreadsheetDateField(pickField(rec.fields, ['Applied date']));
					const firstRespParsed = parseSpreadsheetDateField(
						pickField(rec.fields, ['First response'])
					);
					const lastContactParsed = parseSpreadsheetDateField(
						pickField(rec.fields, ['Last contact'])
					);
					const rawUrlText = pickText(rec.fields, ['Job URL']);
					const safeUrl = rawUrlText && isSafeHttpUrl(rawUrlText) ? rawUrlText : null;

					const existingApp = (
						await tx
							.select()
							.from(applications)
							.where(
								and(eq(applications.userId, actor.userId), eq(applications.legacyId, legacyId))
							)
							.limit(1)
					)[0];

					if (existingApp) {
						await tx
							.update(applications)
							.set({
								firstResponseAt: firstRespParsed.isoTimestamp ?? existingApp.firstResponseAt,
								lastContactAt: lastContactParsed.isoTimestamp ?? existingApp.lastContactAt,
								gmailThreadId: pickField(rec.fields, ['Gmail thread ID'])
									? String(pickField(rec.fields, ['Gmail thread ID']))
									: existingApp.gmailThreadId,
								lastEmailId: pickField(rec.fields, ['Last email ID'])
									? String(pickField(rec.fields, ['Last email ID']))
									: existingApp.lastEmailId,
								version: existingApp.version + 1,
								updatedAt: nowIso
							})
							.where(eq(applications.id, existingApp.id));
						await upsertMapping(tx, {
							sheetName,
							legacyId,
							rowNumber: rec.rowNumber,
							rowChecksum,
							entityType: 'application',
							entityId: existingApp.id,
							rawFields: rec.fields
						});
						updatedTotal += 1;
					} else {
						// Link exact matching job only when official canonical URL matches
						const canonical = canonicalizeJobUrl(safeUrl);
						const linkedJob = canonical
							? (
									await tx
										.select()
										.from(jobs)
										.where(and(eq(jobs.userId, actor.userId), eq(jobs.canonicalUrl, canonical)))
										.limit(1)
								)[0]
							: undefined;

						const appId = crypto.randomUUID();
						await tx.insert(applications).values({
							id: appId,
							userId: actor.userId,
							jobId: linkedJob?.id ?? null,
							legacyId,
							companyNameSnapshot: companyName,
							roleTitleSnapshot: roleTitle,
							countrySnapshot: pickField(rec.fields, ['Country'])
								? String(pickField(rec.fields, ['Country']))
										.trim()
										.toUpperCase()
								: null,
							locationSnapshot: pickField(rec.fields, ['City / location'])
								? String(pickField(rec.fields, ['City / location']))
								: null,
							workMode: pickText(rec.fields, ['Work mode'], 'unknown')
								.toLowerCase()
								.includes('remote')
								? 'remote'
								: pickText(rec.fields, ['Work mode']).toLowerCase().includes('hybrid')
									? 'hybrid'
									: pickText(rec.fields, ['Work mode']).toLowerCase().includes('onsite')
										? 'onsite'
										: 'unknown',
							visaSponsorshipText: pickField(rec.fields, ['Visa sponsorship'])
								? String(pickField(rec.fields, ['Visa sponsorship']))
								: null,
							status,
							sourceName: pickField(rec.fields, ['Source'])
								? String(pickField(rec.fields, ['Source']))
								: 'sheet_import',
							applicationUrl: safeUrl,
							appliedDate: appliedParsed.isoDate,
							firstResponseAt: firstRespParsed.isoTimestamp,
							lastContactAt: lastContactParsed.isoTimestamp,
							resumeVersion: pickField(rec.fields, ['Resume version'])
								? String(pickField(rec.fields, ['Resume version']))
								: null,
							salaryExpectationMin: parseNullableInteger(
								pickField(rec.fields, ['Annual salary min', 'Annual salary min/max'])
							),
							salaryExpectationMax: parseNullableInteger(
								pickField(rec.fields, ['Annual salary max'])
							),
							salaryExpectationCurrency: pickField(rec.fields, ['Currency'])
								? String(pickField(rec.fields, ['Currency']))
								: null,
							recruiterContactName: pickField(rec.fields, ['Recruiter/contact'])
								? String(pickField(rec.fields, ['Recruiter/contact']))
								: null,
							gmailThreadId: pickField(rec.fields, ['Gmail thread ID'])
								? String(pickField(rec.fields, ['Gmail thread ID']))
								: null,
							lastEmailId: pickField(rec.fields, ['Last email ID'])
								? String(pickField(rec.fields, ['Last email ID']))
								: null,
							notes: pickField(rec.fields, ['Notes'])
								? String(pickField(rec.fields, ['Notes']))
								: null,
							createdAt: nowIso,
							updatedAt: nowIso
						});

						await tx.insert(applicationEvents).values({
							userId: actor.userId,
							applicationId: appId,
							eventType: 'imported',
							happenedAt: appliedParsed.isoTimestamp ?? nowIso,
							sourceType: 'import',
							actor: actor.actorType,
							newStatus: status,
							note: `Imported from ${sheetName} row ${rec.rowNumber} (legacy ID ${legacyId}).`,
							createdAt: nowIso
						});

						if (!explicitLegacyId) {
							reviewTotal += 1;
							await tx.insert(reviewQueue).values({
								userId: actor.userId,
								itemType: 'missing_legacy_id',
								entityId: appId,
								payloadJson: JSON.stringify({
									sheetName,
									rowNumber: rec.rowNumber,
									assignedLegacyId: legacyId
								}),
								reason:
									'Application row lacked Application ID; assigned deterministic migration ID for review.',
								status: 'pending'
							});
						}

						await upsertMapping(tx, {
							sheetName,
							legacyId,
							rowNumber: rec.rowNumber,
							rowChecksum,
							entityType: 'application',
							entityId: appId,
							rawFields: rec.fields
						});
						createdTotal += 1;
					}
					continue;
				}

				if (classified.domain === 'companies') {
					const name = pickText(rec.fields, ['Company', 'Name']);
					if (!name) continue;
					const co = await findOrCreateCompany(tx, actor.userId, {
						name,
						country: pickField(rec.fields, ['Country'])
							? String(pickField(rec.fields, ['Country']))
							: null,
						careersUrl: pickField(rec.fields, ['Careers URL', 'Careers'])
							? String(pickField(rec.fields, ['Careers URL', 'Careers']))
							: null,
						source: 'sheet_import'
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'company',
						entityId: co.id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'contacts') {
					const name = pickText(rec.fields, ['Name', 'Recruiter', 'Recruiter/contact']);
					if (!name) continue;
					const companyName = pickField(rec.fields, ['Company'])
						? String(pickField(rec.fields, ['Company'])).trim()
						: null;
					const co = companyName
						? await findOrCreateCompany(tx, actor.userId, {
								name: companyName,
								source: 'sheet_import'
							})
						: null;
					const email = pickField(rec.fields, ['Public work email', 'Email'])
						? String(pickField(rec.fields, ['Public work email', 'Email'])).trim()
						: null;
					const profile = pickField(rec.fields, ['Public LinkedIn profile', 'Profile'])
						? String(pickField(rec.fields, ['Public LinkedIn profile', 'Profile'])).trim()
						: null;
					const contactId = crypto.randomUUID();
					await tx.insert(contacts).values({
						id: contactId,
						userId: actor.userId,
						companyId: co?.id ?? null,
						name,
						roleTitle: pickField(rec.fields, ['Role', 'Role/context'])
							? String(pickField(rec.fields, ['Role', 'Role/context']))
							: null,
						publicWorkEmail: email,
						verifiedProfileUrl: profile && isSafeHttpUrl(profile) ? profile : null,
						isVerified: Boolean(email || (profile && isSafeHttpUrl(profile))),
						confidence: email ? 'verified_public' : 'unverified',
						notes: pickField(rec.fields, ['Notes'])
							? String(pickField(rec.fields, ['Notes']))
							: null,
						createdAt: nowIso,
						updatedAt: nowIso
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'contact',
						entityId: contactId,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'agencies') {
					const name = pickText(rec.fields, ['Agency', 'Name']);
					if (!name) continue;
					const id = crypto.randomUUID();
					await tx.insert(agencyReferences).values({
						id,
						userId: actor.userId,
						name,
						region: pickText(rec.fields, ['Region', 'Country'], 'AE'),
						contactEmail: pickOptionalText(rec.fields, ['Email', 'Contact']),
						verificationStatus: pickText(rec.fields, ['Status', 'Verification'])
							.toLowerCase()
							.includes('verified')
							? 'verified'
							: 'unverified_screenshot',
						sourceNote: pickText(rec.fields, ['Source', 'Notes'], 'Imported from UAE Agencies tab'),
						createdAt: nowIso,
						updatedAt: nowIso
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'agency',
						entityId: id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'email_events') {
					const messageId = pickText(rec.fields, ['Message ID', 'Email ID'], legacyId);
					const id = crypto.randomUUID();
					await tx
						.insert(emailEvents)
						.values({
							id,
							userId: actor.userId,
							provider: 'gmail',
							accountKey: 'imported',
							messageId,
							threadId: pickOptionalText(rec.fields, ['Thread ID', 'Gmail thread ID']),
							happenedAt:
								parseSpreadsheetDateField(pickField(rec.fields, ['Timestamp', 'Date']))
									.isoTimestamp ?? nowIso,
							senderMinimized: pickText(rec.fields, ['Sender', 'From'], 'unknown'),
							subjectMinimized: pickText(rec.fields, ['Subject'], 'Imported email event'),
							classification: pickText(rec.fields, ['Classification', 'Event'], 'other'),
							reviewOutcome: 'review',
							rawMetadataJson: JSON.stringify(rec.fields),
							createdAt: nowIso
						})
						.onConflictDoNothing();
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'email_event',
						entityId: id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'cv_evidence') {
					const title = pickText(rec.fields, ['Title', 'Point', 'Story']);
					if (!title) continue;
					const catRaw = pickText(rec.fields, ['Category', 'Type'], 'production').toLowerCase();
					const id = crypto.randomUUID();
					await tx.insert(careerEvidence).values({
						id,
						userId: actor.userId,
						category: catRaw.includes('personal') ? 'personal' : 'production',
						title,
						organizationOrProject: pickText(rec.fields, ['Organization', 'Project'], 'Imported'),
						summary: pickText(rec.fields, ['Summary', 'Details', 'Description'], title),
						impactMetrics: pickOptionalText(rec.fields, ['Impact', 'Metrics']),
						createdAt: nowIso,
						updatedAt: nowIso
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'career_evidence',
						entityId: id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'interviews') {
					const companyName = pickText(rec.fields, ['Company']);
					const roundLabel = pickText(rec.fields, ['Round', 'Stage'], 'Interview');
					const appIdText = pickText(rec.fields, ['Application ID']);
					const targetApp = appIdText
						? (
								await tx
									.select()
									.from(applications)
									.where(
										and(eq(applications.userId, actor.userId), eq(applications.legacyId, appIdText))
									)
									.limit(1)
							)[0]
						: companyName
							? (
									await tx
										.select()
										.from(applications)
										.where(
											and(
												eq(applications.userId, actor.userId),
												eq(applications.companyNameSnapshot, companyName)
											)
										)
										.limit(1)
								)[0]
							: undefined;
					if (!targetApp) {
						reviewTotal += 1;
						await tx.insert(reviewQueue).values({
							userId: actor.userId,
							itemType: 'unlinked_interview',
							payloadJson: JSON.stringify({
								sheetName,
								rowNumber: rec.rowNumber,
								fields: rec.fields
							}),
							reason: 'Interview row could not match an application ID cleanly.',
							status: 'pending'
						});
						continue;
					}
					const dt = parseSpreadsheetDateField(pickField(rec.fields, ['Date', 'Scheduled']));
					const id = crypto.randomUUID();
					await tx.insert(interviews).values({
						id,
						userId: actor.userId,
						applicationId: targetApp.id,
						roundLabel,
						scheduledAtUtc: dt.isoTimestamp ?? nowIso,
						originalTimezone: pickText(rec.fields, ['Timezone'], 'Asia/Kolkata'),
						format: pickText(rec.fields, ['Format'], 'video'),
						status: 'scheduled',
						prepNotes: pickOptionalText(rec.fields, ['Notes']),
						createdAt: nowIso,
						updatedAt: nowIso
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'interview',
						entityId: id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'offers') {
					const appIdText = pickText(rec.fields, ['Application ID']);
					const targetApp = appIdText
						? (
								await tx
									.select()
									.from(applications)
									.where(
										and(eq(applications.userId, actor.userId), eq(applications.legacyId, appIdText))
									)
									.limit(1)
							)[0]
						: undefined;
					if (!targetApp) {
						reviewTotal += 1;
						continue;
					}
					const id = crypto.randomUUID();
					await tx.insert(offers).values({
						id,
						userId: actor.userId,
						applicationId: targetApp.id,
						offerDate:
							parseSpreadsheetDateField(pickField(rec.fields, ['Offer date', 'Date'])).isoDate ??
							nowIso.slice(0, 10),
						currency: pickText(rec.fields, ['Currency'], 'USD'),
						annualBase: parseNullableInteger(pickField(rec.fields, ['Annual base', 'Base'])),
						annualBonus: parseNullableInteger(pickField(rec.fields, ['Bonus'])),
						status: 'pending',
						notes: pickOptionalText(rec.fields, ['Notes']),
						createdAt: nowIso,
						updatedAt: nowIso
					});
					await upsertMapping(tx, {
						sheetName,
						legacyId,
						rowNumber: rec.rowNumber,
						rowChecksum,
						entityType: 'offer',
						entityId: id,
						rawFields: rec.fields
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'search_strategy') {
					const key = pickText(rec.fields, ['Key', 'Title'], legacyId);
					await tx
						.insert(searchStrategy)
						.values({
							userId: actor.userId,
							key,
							category: pickText(rec.fields, ['Category'], 'general'),
							title: pickText(rec.fields, ['Title', 'Key'], key),
							content: pickText(rec.fields, ['Content', 'Notes']),
							updatedAt: nowIso
						})
						.onConflictDoNothing();
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'sync_log') {
					const id = crypto.randomUUID();
					await tx.insert(syncRuns).values({
						id,
						userId: actor.userId,
						source: pickText(rec.fields, ['Source'], 'sheet_sync_log'),
						status: 'completed',
						startedAt:
							parseSpreadsheetDateField(pickField(rec.fields, ['Timestamp', 'Date']))
								.isoTimestamp ?? nowIso,
						summaryJson: JSON.stringify(rec.fields),
						createdAt: nowIso
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'radar_log') {
					await tx.insert(researchRuns).values({
						userId: actor.userId,
						source: pickText(rec.fields, ['Source'], 'radar_log'),
						querySummary: pickText(rec.fields, ['Query', 'Summary'], 'Imported radar entry'),
						status: 'completed',
						startedAt:
							parseSpreadsheetDateField(pickField(rec.fields, ['Date', 'Timestamp']))
								.isoTimestamp ?? nowIso
					});
					createdTotal += 1;
					continue;
				}

				if (classified.domain === 'setup') {
					const weekly = parseNullableInteger(pickField(rec.fields, ['Weekly target']));
					const followUp = parseNullableInteger(pickField(rec.fields, ['Follow-up days']));
					if (weekly || followUp) {
						await tx
							.update(userPreferences)
							.set({
								weeklyTarget: weekly ?? undefined,
								followUpDays: followUp ?? undefined,
								updatedAt: nowIso
							})
							.where(eq(userPreferences.userId, actor.userId));
					}
					unchangedTotal += 1;
				}
			}
		}

		await tx
			.update(importRuns)
			.set({
				status: 'committed',
				backupExportId,
				createdCount: createdTotal,
				updatedCount: updatedTotal,
				unchangedCount: unchangedTotal,
				conflictCount: reviewTotal,
				committedAt: nowIso
			})
			.where(eq(importRuns.id, importRunId));

		await writeAuditLog(tx, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'import.commit',
			entityType: 'import_run',
			entityId: importRunId,
			requestId: actor.requestId,
			after: {
				backupExportId,
				createdTotal,
				updatedTotal,
				unchangedTotal,
				reviewTotal
			}
		});
	});

	const countsAfterCommit = await (
		await import('./exporter')
	).countWorkspaceEntities(db, actor.userId);
	return {
		alreadyCommitted: false,
		importRunId,
		backupExportId,
		committedAt: nowIso,
		outcomes: {
			created: createdTotal,
			updated: updatedTotal,
			unchanged: unchangedTotal,
			queuedForReview: reviewTotal
		},
		reconciliation: {
			sourceTotalRows: stored.report.totals.totalRows,
			dbCountsAfterCommit: countsAfterCommit
		}
	};
}
