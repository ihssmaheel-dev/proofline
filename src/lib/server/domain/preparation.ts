import crypto from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import {
	findIdempotencyRecord,
	hashRequestPayload,
	saveIdempotencyRecord,
	writeAuditLog
} from '../audit/audit';
import type { DbClient } from '../db/client';
import { containsLike } from '../db/like';
import {
	careerEvidence,
	dailyPlans,
	importRuns,
	prepAssignments,
	prepAttempts,
	prepCategories,
	prepItemVersions,
	prepItems,
	previewBatches,
	tasks,
	type ActorType,
	type PrepCategory,
	type PrepResultStatus
} from '../db/schema';
import { prepBankJsonSchema } from '#lib/validation';
import { buildWorkspaceJsonBackup } from '../imports/exporter';
import { addDaysToIsoDate, formatDateInZone, getIsoWeekBounds } from './dates';
import { DomainError } from './errors';
import { getUserPreferences } from './insights';
import { getPersistedDailyPlan, updateTask, upsertDailyPlan } from './tasks';

export type PrepBankPayload = z.infer<typeof prepBankJsonSchema>;

export interface NormalizedPrepItem {
	stableId: string;
	dayNumber: number;
	theme: string;
	category: PrepCategory;
	title: string;
	prompt: string;
	suggestedAnswer: string | null;
	followUp: string | null;
	examplesText: string | null;
	ruleText: string | null;
	completionGuidance: string | null;
	language: string | null;
	estimatedMinutes: number;
	contentHash: string;
}

const SLOT_LABELS: Record<PrepCategory, string> = {
	behavioral: 'HR / Behavioral',
	technical: 'Technical',
	english: 'Spoken English',
	coding: 'Coding Practice'
};

export interface PrepCategoryInfo {
	slug: string;
	label: string;
	defaultMinutes: number;
	includeInDaily: boolean;
	isBuiltIn: boolean;
	sortOrder: number;
}

const DEFAULT_PREP_CATEGORY_INFOS: PrepCategoryInfo[] = [
	{
		slug: 'behavioral',
		label: 'HR / Behavioral',
		defaultMinutes: 5,
		includeInDaily: true,
		isBuiltIn: true,
		sortOrder: 1
	},
	{
		slug: 'technical',
		label: 'Technical',
		defaultMinutes: 5,
		includeInDaily: true,
		isBuiltIn: true,
		sortOrder: 2
	},
	{
		slug: 'english',
		label: 'Spoken English',
		defaultMinutes: 8,
		includeInDaily: true,
		isBuiltIn: true,
		sortOrder: 3
	},
	{
		slug: 'coding',
		label: 'Coding Practice',
		defaultMinutes: 15,
		includeInDaily: true,
		isBuiltIn: true,
		sortOrder: 4
	}
];

function slugifyPrepCategory(label: string): string {
	return label
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 36);
}

/**
 * Pure read-only retrieval of built-in + custom owner preparation categories.
 */
export async function listPrepCategories(
	db: DbClient,
	userId: string
): Promise<PrepCategoryInfo[]> {
	const customRows = await db
		.select()
		.from(prepCategories)
		.where(eq(prepCategories.userId, userId))
		.orderBy(asc(prepCategories.sortOrder), asc(prepCategories.label));

	const bySlug = new Map<string, PrepCategoryInfo>();
	for (const def of DEFAULT_PREP_CATEGORY_INFOS) {
		bySlug.set(def.slug, def);
	}
	for (const row of customRows) {
		bySlug.set(row.slug, {
			slug: row.slug,
			label: row.label,
			defaultMinutes: row.defaultMinutes,
			includeInDaily: row.includeInDaily,
			isBuiltIn: DEFAULT_PREP_CATEGORY_INFOS.some((d) => d.slug === row.slug),
			sortOrder: row.sortOrder
		});
	}
	return [...bySlug.values()].sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function createPrepCategory(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: { label: string; defaultMinutes?: number; includeInDaily?: boolean }
) {
	if (actor.actorType !== 'owner') {
		throw new DomainError('FORBIDDEN', 'Only the workspace owner can add preparation categories.');
	}
	const cleanLabel = input.label.trim();
	const slug = slugifyPrepCategory(cleanLabel);
	if (slug.length < 2) {
		throw new DomainError(
			'VALIDATION',
			'Category name must contain at least 2 alphanumeric characters.'
		);
	}

	const existing = await listPrepCategories(db, actor.userId);
	if (existing.some((c) => c.slug === slug || c.label.toLowerCase() === cleanLabel.toLowerCase())) {
		throw new DomainError('CONFLICT', `Category "${cleanLabel}" already exists.`);
	}

	const nowIso = new Date().toISOString();
	const id = crypto.randomUUID();
	const [created] = await db
		.insert(prepCategories)
		.values({
			id,
			userId: actor.userId,
			slug,
			label: cleanLabel,
			defaultMinutes: input.defaultMinutes ?? 10,
			includeInDaily: input.includeInDaily ?? true,
			sortOrder: 50 + existing.length,
			createdAt: nowIso,
			updatedAt: nowIso
		})
		.returning();

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'prep_category.create',
		entityType: 'prep_category',
		entityId: id,
		requestId: actor.requestId,
		after: { slug, label: cleanLabel, includeInDaily: input.includeInDaily ?? true }
	});

	return created;
}

export async function createPrepItem(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		category: string;
		stableId?: string;
		dayNumber?: number;
		theme?: string;
		prompt: string;
		suggestedAnswer?: string | null;
		followUp?: string | null;
		examplesText?: string | null;
		ruleText?: string | null;
		language?: string | null;
		estimatedMinutes?: number;
		assignToday?: boolean;
	}
) {
	if (actor.actorType !== 'owner') {
		throw new DomainError('FORBIDDEN', 'Only the workspace owner can add preparation items.');
	}
	const categorySlug = input.category.trim().toLowerCase();
	const categories = await listPrepCategories(db, actor.userId);
	const matchedCategory = categories.find((c) => c.slug === categorySlug);
	if (!matchedCategory) {
		throw new DomainError('VALIDATION', `Unknown preparation category "${input.category}".`);
	}

	const prefix =
		categorySlug
			.replace(/[^a-z0-9]/g, '')
			.toUpperCase()
			.slice(0, 6) || 'CUSTOM';
	const stableId = input.stableId
		? input.stableId.trim().toUpperCase()
		: `${prefix}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;

	const duplicate = (
		await db
			.select({ id: prepItems.id })
			.from(prepItems)
			.where(and(eq(prepItems.userId, actor.userId), eq(prepItems.stableId, stableId)))
			.limit(1)
	)[0];
	if (duplicate) {
		throw new DomainError('CONFLICT', `Preparation item "${stableId}" already exists.`);
	}

	const cleanTheme = (input.theme ?? matchedCategory.label).trim() || matchedCategory.label;
	const normalizedBase: Omit<NormalizedPrepItem, 'contentHash'> = {
		stableId,
		dayNumber: input.dayNumber ?? 1,
		theme: cleanTheme,
		category: categorySlug as PrepCategory,
		title: summarizeTitle(stableId, input.prompt),
		prompt: input.prompt.trim(),
		suggestedAnswer: input.suggestedAnswer?.trim() || null,
		followUp: input.followUp?.trim() || null,
		examplesText: input.examplesText?.trim() || null,
		ruleText: input.ruleText?.trim() || null,
		completionGuidance: null,
		language: input.language?.trim() || null,
		estimatedMinutes: input.estimatedMinutes ?? matchedCategory.defaultMinutes
	};
	const contentHash = computeItemContentHash(normalizedBase);
	const nowIso = new Date().toISOString();
	const itemId = crypto.randomUUID();

	const [created] = await db
		.insert(prepItems)
		.values({
			id: itemId,
			userId: actor.userId,
			stableId: normalizedBase.stableId,
			dayNumber: normalizedBase.dayNumber,
			theme: normalizedBase.theme,
			category: categorySlug,
			title: normalizedBase.title,
			prompt: normalizedBase.prompt,
			suggestedAnswer: normalizedBase.suggestedAnswer,
			followUp: normalizedBase.followUp,
			examplesText: normalizedBase.examplesText,
			ruleText: normalizedBase.ruleText,
			completionGuidance: normalizedBase.completionGuidance,
			language: normalizedBase.language,
			estimatedMinutes: normalizedBase.estimatedMinutes,
			contentVersion: 1,
			contentHash,
			createdAt: nowIso,
			updatedAt: nowIso
		})
		.returning();

	await db.insert(prepItemVersions).values({
		id: crypto.randomUUID(),
		userId: actor.userId,
		prepItemId: itemId,
		versionNumber: 1,
		contentHash,
		snapshotJson: JSON.stringify(normalizedBase),
		createdAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'prep_item.create',
		entityType: 'prep_item',
		entityId: itemId,
		requestId: actor.requestId,
		after: { stableId, category: categorySlug, theme: cleanTheme }
	});

	if (input.assignToday) {
		const prefs = await getUserPreferences(db, actor.userId);
		const todayDate = formatDateInZone(new Date(), prefs.timezone);
		const persisted = await getPersistedDailyPlan(db, actor.userId, todayDate);
		const activePlan =
			persisted.plan ??
			(await upsertDailyPlan(db, actor, {
				planDate: todayDate,
				objective: `Daily preparation & career moves for ${todayDate}`,
				taskIds: [],
				rationale: 'Initialized daily plan for custom preparation item.'
			}));
		const { task } = await assignPrepSlotToPlan(db, actor, { plan: activePlan, item: created });
		const prevIds = persisted.plan ? (JSON.parse(persisted.plan.taskIdsJson) as string[]) : [];
		await upsertDailyPlan(db, actor, {
			planDate: todayDate,
			objective: activePlan.objective,
			taskIds: [...new Set([task.id, ...prevIds])],
			rationale: activePlan.rationale,
			expectedVersion: activePlan.version
		});
	}

	return created;
}

export async function togglePrepItemRead(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: { prepItemId: string; prepAssignmentId?: string | null; read: boolean }
) {
	if (actor.actorType !== 'owner') {
		throw new DomainError('FORBIDDEN', 'Only the workspace owner can update read state.');
	}
	if (input.read) {
		return recordPrepAttempt(db, actor, {
			prepItemId: input.prepItemId,
			prepAssignmentId: input.prepAssignmentId,
			revealedAnswer: true,
			resultStatus: 'completed',
			confidence: 4,
			markTaskDone: true
		});
	}

	const trimmed = input.prepItemId.trim();
	const whereCondition = UUID_RE.test(trimmed)
		? and(eq(prepItems.userId, actor.userId), eq(prepItems.id, trimmed))
		: and(eq(prepItems.userId, actor.userId), eq(prepItems.stableId, trimmed.toUpperCase()));
	const item = (await db.select().from(prepItems).where(whereCondition).limit(1))[0];
	if (!item) {
		throw new DomainError('NOT_FOUND', 'Preparation item not found.');
	}

	const nowIso = new Date().toISOString();
	const [updated] = await db
		.update(prepItems)
		.set({
			needsReview: false,
			reviewDueDate: null,
			lastAttemptedAt: null,
			lastResult: null,
			version: item.version + 1,
			updatedAt: nowIso
		})
		.where(and(eq(prepItems.id, item.id), eq(prepItems.userId, actor.userId)))
		.returning();

	if (input.prepAssignmentId) {
		const assignment = (
			await db
				.select()
				.from(prepAssignments)
				.where(
					and(
						eq(prepAssignments.id, input.prepAssignmentId),
						eq(prepAssignments.userId, actor.userId)
					)
				)
				.limit(1)
		)[0];
		if (assignment) {
			const linkedTask = (
				await db
					.select()
					.from(tasks)
					.where(and(eq(tasks.id, assignment.taskId), eq(tasks.userId, actor.userId)))
					.limit(1)
			)[0];
			if (linkedTask && linkedTask.status === 'done') {
				await updateTask(db, actor, linkedTask.id, {
					status: 'open',
					expectedVersion: linkedTask.version
				});
			}
		}
	}

	return updated;
}

function computeItemContentHash(item: Omit<NormalizedPrepItem, 'contentHash'>): string {
	return crypto
		.createHash('sha256')
		.update(
			JSON.stringify({
				stableId: item.stableId,
				dayNumber: item.dayNumber,
				theme: item.theme,
				category: item.category,
				title: item.title,
				prompt: item.prompt,
				suggestedAnswer: item.suggestedAnswer,
				followUp: item.followUp,
				examplesText: item.examplesText,
				ruleText: item.ruleText,
				completionGuidance: item.completionGuidance,
				language: item.language,
				estimatedMinutes: item.estimatedMinutes
			})
		)
		.digest('hex');
}

function summarizeTitle(prefix: string, rawText: string): string {
	const collapsed = rawText.replace(/\s+/g, ' ').trim();
	const combined = `${prefix}: ${collapsed}`;
	return combined.length <= 130 ? combined : `${combined.slice(0, 127)}...`;
}

export function normalizePrepBank(bank: PrepBankPayload): NormalizedPrepItem[] {
	const out: NormalizedPrepItem[] = [];

	for (const day of bank.days) {
		const cleanTheme = day.theme.trim();
		for (const q of day.interview) {
			const stableId = q.id.trim().toUpperCase();
			const base: Omit<NormalizedPrepItem, 'contentHash'> = {
				stableId,
				dayNumber: day.day,
				theme: cleanTheme,
				category: q.category,
				title: summarizeTitle(stableId, q.question),
				prompt: q.question.trim(),
				suggestedAnswer: q.suggestedAnswer.trim(),
				followUp: q.followUp?.trim() || null,
				examplesText: null,
				ruleText: null,
				completionGuidance: null,
				language: null,
				estimatedMinutes: 5
			};
			out.push({ ...base, contentHash: computeItemContentHash(base) });
		}

		const enId = day.english.id.trim().toUpperCase();
		const enBase: Omit<NormalizedPrepItem, 'contentHash'> = {
			stableId: enId,
			dayNumber: day.day,
			theme: cleanTheme,
			category: 'english',
			title: summarizeTitle(enId, day.english.task),
			prompt: day.english.task.trim(),
			suggestedAnswer: null,
			followUp: null,
			examplesText: null,
			ruleText: null,
			completionGuidance: day.english.completion.trim(),
			language: 'English',
			estimatedMinutes: day.english.minutes
		};
		out.push({ ...enBase, contentHash: computeItemContentHash(enBase) });

		const codeId = day.coding.id.trim().toUpperCase();
		const codeBase: Omit<NormalizedPrepItem, 'contentHash'> = {
			stableId: codeId,
			dayNumber: day.day,
			theme: cleanTheme,
			category: 'coding',
			title: summarizeTitle(codeId, day.coding.prompt),
			prompt: day.coding.prompt.trim(),
			suggestedAnswer: null,
			followUp: null,
			examplesText: day.coding.examples.trim(),
			ruleText: day.coding.rule.trim(),
			completionGuidance: day.coding.rule.trim(),
			language: day.coding.language.trim(),
			estimatedMinutes: day.coding.minutes
		};
		out.push({ ...codeBase, contentHash: computeItemContentHash(codeBase) });
	}

	return out;
}

export async function previewPreparationImport(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: { sourceName?: string; bank: PrepBankPayload }
) {
	const sourceName = input.sourceName?.trim() || 'interview-bank.json';
	const normalized = normalizePrepBank(input.bank);
	const existing = await db.select().from(prepItems).where(eq(prepItems.userId, actor.userId));
	const existingByStable = new Map(existing.map((row) => [row.stableId, row]));

	const existingIds = existing.map((row) => row.id);
	const attemptedItemIds = new Set<string>();
	if (existingIds.length > 0) {
		const attempts = await db
			.select({ prepItemId: prepAttempts.prepItemId })
			.from(prepAttempts)
			.where(
				and(eq(prepAttempts.userId, actor.userId), inArray(prepAttempts.prepItemId, existingIds))
			);
		for (const row of attempts) {
			attemptedItemIds.add(row.prepItemId);
		}
	}

	const countsByCategory: Record<PrepCategory, number> = {
		behavioral: 0,
		technical: 0,
		english: 0,
		coding: 0
	};

	const toCreateStableIds: string[] = [];
	const changedItems: Array<{
		stableId: string;
		category: PrepCategory;
		title: string;
		currentVersion: number;
		nextVersion: number;
		preservesAttemptHistory: boolean;
	}> = [];
	let unchangedCount = 0;

	for (const item of normalized) {
		countsByCategory[item.category] += 1;
		const hit = existingByStable.get(item.stableId);
		if (!hit) {
			toCreateStableIds.push(item.stableId);
		} else if (hit.contentHash !== item.contentHash) {
			changedItems.push({
				stableId: item.stableId,
				category: item.category,
				title: item.title,
				currentVersion: hit.contentVersion,
				nextVersion: hit.contentVersion + 1,
				preservesAttemptHistory: attemptedItemIds.has(hit.id)
			});
		} else {
			unchangedCount += 1;
		}
	}

	const previewPayload = {
		sourceName,
		schemaVersion: input.bank.schemaVersion,
		normalized
	};
	const checksum = crypto.createHash('sha256').update(JSON.stringify(previewPayload)).digest('hex');

	const previewResult = {
		sourceName,
		checksum,
		totalItems: normalized.length,
		countsByCategory,
		createdCount: toCreateStableIds.length,
		updatedCount: changedItems.length,
		unchangedCount,
		changedItems
	};

	const previewId = crypto.randomUUID();
	const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

	await db.insert(previewBatches).values({
		id: previewId,
		userId: actor.userId,
		kind: 'prep_bank',
		checksum,
		itemsJson: JSON.stringify(previewPayload),
		previewResultJson: JSON.stringify(previewResult),
		expiresAt
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'prep_import.preview',
		entityType: 'prep_import',
		entityId: previewId,
		requestId: actor.requestId,
		after: {
			sourceName,
			totalItems: normalized.length,
			createdCount: toCreateStableIds.length,
			updatedCount: changedItems.length,
			unchangedCount
		}
	});

	return {
		previewId,
		expiresAt,
		...previewResult
	};
}

export interface PrepImportCommitResult {
	alreadyCommitted: boolean;
	importRunId?: string;
	previewId: string;
	sourceName?: string;
	backupExportId?: string;
	totalItems?: number;
	createdCount?: number;
	updatedCount?: number;
	unchangedCount?: number;
	changedStableIds?: string[];
	committedAt: string | null;
}

export async function commitPreparationImport(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		previewId: string;
		checksum: string;
		backupConfirmed?: boolean;
		operationId?: string;
	}
): Promise<PrepImportCommitResult> {
	if (input.backupConfirmed === false) {
		throw new DomainError('VALIDATION', 'Backup readiness confirmation is required before commit.');
	}

	const requestHash = input.operationId
		? hashRequestPayload({ previewId: input.previewId, checksum: input.checksum })
		: null;

	if (input.operationId && requestHash) {
		const existingOp = await findIdempotencyRecord(
			db,
			actor.userId,
			'prep_import:commit',
			input.operationId
		);
		if (existingOp) {
			if (existingOp.requestHash !== requestHash) {
				throw new DomainError(
					'CONFLICT',
					'operationId reused with a different preparation import commit.'
				);
			}
			return JSON.parse(existingOp.responseBodyJson) as PrepImportCommitResult;
		}
	}

	const preview = (
		await db
			.select()
			.from(previewBatches)
			.where(and(eq(previewBatches.id, input.previewId), eq(previewBatches.userId, actor.userId)))
			.limit(1)
	)[0];

	if (!preview || preview.kind !== 'prep_bank') {
		throw new DomainError('NOT_FOUND', 'Preparation import preview batch not found.');
	}
	if (preview.checksum !== input.checksum) {
		throw new DomainError('CONFLICT', 'Preparation import preview checksum mismatch.');
	}

	if (preview.committedAt) {
		const prevReport = JSON.parse(preview.previewResultJson) as {
			sourceName: string;
			totalItems: number;
		};
		return {
			alreadyCommitted: true,
			previewId: preview.id,
			sourceName: prevReport.sourceName,
			totalItems: prevReport.totalItems,
			committedAt: preview.committedAt
		};
	}

	if (preview.expiresAt <= new Date().toISOString()) {
		throw new DomainError('CONFLICT', 'Preparation import preview has expired; run preview again.');
	}

	const nowIso = new Date().toISOString();

	// Compute deterministic pre-commit workspace snapshot digest outside the write lock
	const preCommitBackup = await buildWorkspaceJsonBackup(db, actor.userId);
	const backupExportId = crypto
		.createHash('sha256')
		.update(JSON.stringify(preCommitBackup.data))
		.digest('hex')
		.slice(0, 16);

	const payload = JSON.parse(preview.itemsJson) as {
		sourceName: string;
		normalized: NormalizedPrepItem[];
	};

	const txResult: PrepImportCommitResult = await db.transaction(
		async (txRaw): Promise<PrepImportCommitResult> => {
			const tx = txRaw as unknown as DbClient;

			// Claim preview commit atomically inside the same transaction as all item mutations
			const claimed = await tx
				.update(previewBatches)
				.set({ committedAt: nowIso })
				.where(
					and(
						eq(previewBatches.id, preview.id),
						eq(previewBatches.userId, actor.userId),
						sql`${previewBatches.committedAt} IS NULL`
					)
				)
				.returning({ id: previewBatches.id });

			if (!claimed[0]) {
				return {
					alreadyCommitted: true,
					previewId: preview.id,
					committedAt: nowIso
				};
			}

			const existing = await tx.select().from(prepItems).where(eq(prepItems.userId, actor.userId));
			const existingByStable = new Map(existing.map((row) => [row.stableId, row]));

			let createdCount = 0;
			let updatedCount = 0;
			let unchangedCount = 0;
			const changedStableIds: string[] = [];

			for (const item of payload.normalized) {
				const hit = existingByStable.get(item.stableId);
				if (!hit) {
					const itemId = crypto.randomUUID();
					await tx
						.insert(prepItems)
						.values({
							id: itemId,
							userId: actor.userId,
							stableId: item.stableId,
							dayNumber: item.dayNumber,
							theme: item.theme,
							category: item.category,
							title: item.title,
							prompt: item.prompt,
							suggestedAnswer: item.suggestedAnswer,
							followUp: item.followUp,
							examplesText: item.examplesText,
							ruleText: item.ruleText,
							completionGuidance: item.completionGuidance,
							language: item.language,
							estimatedMinutes: item.estimatedMinutes,
							contentVersion: 1,
							contentHash: item.contentHash,
							createdAt: nowIso,
							updatedAt: nowIso
						})
						.onConflictDoNothing();

					await tx
						.insert(prepItemVersions)
						.values({
							id: crypto.randomUUID(),
							userId: actor.userId,
							prepItemId: itemId,
							versionNumber: 1,
							contentHash: item.contentHash,
							snapshotJson: JSON.stringify(item),
							createdAt: nowIso
						})
						.onConflictDoNothing();

					createdCount += 1;
				} else if (hit.contentHash !== item.contentHash) {
					const nextContentVersion = hit.contentVersion + 1;
					// Preserve attempt history, needsReview, reviewDueDate, lastConfidence, lastResult, evidenceId, archive state
					await tx
						.update(prepItems)
						.set({
							dayNumber: item.dayNumber,
							theme: item.theme,
							category: item.category,
							title: item.title,
							prompt: item.prompt,
							suggestedAnswer: item.suggestedAnswer,
							followUp: item.followUp,
							examplesText: item.examplesText,
							ruleText: item.ruleText,
							completionGuidance: item.completionGuidance,
							language: item.language,
							estimatedMinutes: item.estimatedMinutes,
							contentVersion: nextContentVersion,
							contentHash: item.contentHash,
							version: hit.version + 1,
							updatedAt: nowIso
						})
						.where(and(eq(prepItems.id, hit.id), eq(prepItems.userId, actor.userId)));

					await tx
						.insert(prepItemVersions)
						.values({
							id: crypto.randomUUID(),
							userId: actor.userId,
							prepItemId: hit.id,
							versionNumber: nextContentVersion,
							contentHash: item.contentHash,
							snapshotJson: JSON.stringify(item),
							createdAt: nowIso
						})
						.onConflictDoNothing();

					updatedCount += 1;
					changedStableIds.push(item.stableId);
				} else {
					unchangedCount += 1;
				}
			}

			const importRunId = crypto.randomUUID();
			const report = {
				alreadyCommitted: false,
				importRunId,
				previewId: preview.id,
				sourceName: payload.sourceName,
				backupExportId,
				totalItems: payload.normalized.length,
				createdCount,
				updatedCount,
				unchangedCount,
				changedStableIds,
				committedAt: nowIso
			};

			await tx.insert(importRuns).values({
				id: importRunId,
				userId: actor.userId,
				sourceName: payload.sourceName,
				sourceFormat: 'json',
				checksum: preview.checksum,
				status: 'committed',
				dryRunReportJson: preview.previewResultJson,
				backupExportId,
				totalRows: payload.normalized.length,
				createdCount,
				updatedCount,
				unchangedCount,
				conflictCount: updatedCount,
				errorCount: 0,
				committedAt: nowIso,
				createdAt: nowIso
			});

			await writeAuditLog(tx, {
				userId: actor.userId,
				actorType: actor.actorType,
				actorId: actor.actorId,
				action: 'prep_import.commit',
				entityType: 'import_run',
				entityId: importRunId,
				requestId: actor.requestId,
				after: {
					sourceName: payload.sourceName,
					createdCount,
					updatedCount,
					unchangedCount,
					changedStableIds
				}
			});

			if (input.operationId && requestHash) {
				await saveIdempotencyRecord(tx, {
					userId: actor.userId,
					routeKey: 'prep_import:commit',
					idempotencyKey: input.operationId,
					requestHash,
					responseStatus: 200,
					responseBody: report
				});
			}

			return report;
		}
	);

	return txResult;
}

interface PrepCursorPayload {
	dayNumber: number;
	stableId: string;
	id: string;
}

function encodePrepCursor(item: PrepCursorPayload): string {
	return Buffer.from(
		JSON.stringify({
			dayNumber: item.dayNumber,
			stableId: item.stableId,
			id: item.id
		}),
		'utf8'
	).toString('base64url');
}

function decodePrepCursor(raw?: string): PrepCursorPayload | null {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as PrepCursorPayload;
		if (
			typeof parsed.dayNumber === 'number' &&
			typeof parsed.stableId === 'string' &&
			typeof parsed.id === 'string'
		) {
			return parsed;
		}
		return null;
	} catch {
		return null;
	}
}

export async function listPreparationItems(
	db: DbClient,
	userId: string,
	filters: {
		category?: string;
		needsReview?: boolean;
		dayNumber?: number;
		includeArchived?: boolean;
		q?: string;
		limit?: number;
		cursor?: string;
	} = {}
) {
	const limit = Math.min(50, Math.max(1, filters.limit ?? 20));
	const baseConditions = [eq(prepItems.userId, userId)];

	if (!filters.includeArchived) {
		baseConditions.push(eq(prepItems.isArchived, false));
	}
	if (filters.category && filters.category !== 'all') {
		baseConditions.push(eq(prepItems.category, filters.category));
	}
	if (filters.needsReview !== undefined) {
		baseConditions.push(eq(prepItems.needsReview, filters.needsReview));
	}
	if (filters.dayNumber !== undefined) {
		baseConditions.push(eq(prepItems.dayNumber, filters.dayNumber));
	}
	if (filters.q && filters.q.trim()) {
		baseConditions.push(
			or(
				containsLike(prepItems.stableId, filters.q),
				containsLike(prepItems.theme, filters.q),
				containsLike(prepItems.title, filters.q),
				containsLike(prepItems.prompt, filters.q)
			)!
		);
	}

	const totalRow = (
		await db
			.select({ c: sql<number>`count(*)` })
			.from(prepItems)
			.where(and(...baseConditions))
	)[0];

	const pageConditions = [...baseConditions];
	const parsedCursor = decodePrepCursor(filters.cursor);
	if (parsedCursor) {
		pageConditions.push(
			or(
				sql`${prepItems.dayNumber} > ${parsedCursor.dayNumber}`,
				and(
					eq(prepItems.dayNumber, parsedCursor.dayNumber),
					sql`${prepItems.stableId} > ${parsedCursor.stableId}`
				),
				and(
					eq(prepItems.dayNumber, parsedCursor.dayNumber),
					eq(prepItems.stableId, parsedCursor.stableId),
					sql`${prepItems.id} > ${parsedCursor.id}`
				)
			)!
		);
	}

	const rows = await db
		.select()
		.from(prepItems)
		.where(and(...pageConditions))
		.orderBy(asc(prepItems.dayNumber), asc(prepItems.stableId), asc(prepItems.id))
		.limit(limit + 1);

	const hasMore = rows.length > limit;
	const items = hasMore ? rows.slice(0, limit) : rows;
	const last = items[items.length - 1];

	return {
		items,
		nextCursor:
			hasMore && last
				? encodePrepCursor({ dayNumber: last.dayNumber, stableId: last.stableId, id: last.id })
				: null,
		total: Number(totalRow?.c ?? 0)
	};
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPreparationItemDetail(db: DbClient, userId: string, idOrStableId: string) {
	const trimmed = idOrStableId.trim();
	const whereCondition = UUID_RE.test(trimmed)
		? and(eq(prepItems.userId, userId), eq(prepItems.id, trimmed))
		: and(eq(prepItems.userId, userId), eq(prepItems.stableId, trimmed.toUpperCase()));

	const item = (await db.select().from(prepItems).where(whereCondition).limit(1))[0];
	if (!item) return null;

	const prefs = await getUserPreferences(db, userId);
	const todayDate = formatDateInZone(new Date(), prefs.timezone);

	const [versions, attempts, availableEvidence, activeAssignmentRows] = await Promise.all([
		db
			.select()
			.from(prepItemVersions)
			.where(and(eq(prepItemVersions.userId, userId), eq(prepItemVersions.prepItemId, item.id)))
			.orderBy(desc(prepItemVersions.versionNumber)),
		db
			.select()
			.from(prepAttempts)
			.where(and(eq(prepAttempts.userId, userId), eq(prepAttempts.prepItemId, item.id)))
			.orderBy(desc(prepAttempts.createdAt))
			.limit(50),
		db
			.select()
			.from(careerEvidence)
			.where(eq(careerEvidence.userId, userId))
			.orderBy(desc(careerEvidence.updatedAt))
			.limit(30),
		db
			.select({
				assignment: prepAssignments,
				task: tasks
			})
			.from(prepAssignments)
			.innerJoin(tasks, eq(prepAssignments.taskId, tasks.id))
			.where(
				and(
					eq(prepAssignments.userId, userId),
					eq(prepAssignments.prepItemId, item.id),
					eq(prepAssignments.planDate, todayDate)
				)
			)
			.limit(1)
	]);

	const linkedEvidence = item.evidenceId
		? (availableEvidence.find((e) => e.id === item.evidenceId) ?? null)
		: null;

	return {
		item,
		versions,
		attempts,
		linkedEvidence,
		availableEvidence,
		todayAssignment: activeAssignmentRows[0] ?? null
	};
}

/**
 * Pure read-only retrieval of a target day's 4 preparation slots, review queue, and 7d summary.
 */
export async function getPreparationToday(
	db: DbClient,
	userId: string,
	targetDate?: string,
	knownTimezone?: string,
	preloaded?: {
		plan?: typeof dailyPlans.$inferSelect | null;
		categories?: PrepCategoryInfo[];
	}
) {
	const timezone = knownTimezone ?? (await getUserPreferences(db, userId)).timezone;
	const planDate = targetDate ?? formatDateInZone(new Date(), timezone);
	const categories = preloaded?.categories ?? (await listPrepCategories(db, userId));

	const [planResult, assignmentRows, summary7d] = await Promise.all([
		preloaded?.plan !== undefined
			? Promise.resolve({ plan: preloaded.plan })
			: getPersistedDailyPlan(db, userId, planDate, timezone),
		db
			.select({
				assignment: prepAssignments,
				item: prepItems,
				task: tasks
			})
			.from(prepAssignments)
			.innerJoin(prepItems, eq(prepAssignments.prepItemId, prepItems.id))
			.innerJoin(tasks, eq(prepAssignments.taskId, tasks.id))
			.where(and(eq(prepAssignments.userId, userId), eq(prepAssignments.planDate, planDate)))
			.orderBy(asc(prepAssignments.slot)),
		getPracticeSummary(db, userId, '7d', timezone, { categories })
	]);
	const plan = planResult.plan;
	const dueReviews = summary7d.dueReviewItems;

	const labelForSlug = (slug: string) =>
		categories.find((c) => c.slug === slug)?.label ?? SLOT_LABELS[slug as PrepCategory] ?? slug;

	const bySlot = new Map(
		assignmentRows.map((row) => [
			row.assignment.slot,
			{
				...row.assignment,
				slotLabel: labelForSlug(row.assignment.slot),
				item: row.item,
				task: row.task
			}
		])
	);

	const orderedSlugs = [
		...categories.filter((c) => c.includeInDaily).map((c) => c.slug),
		...assignmentRows.map((r) => r.assignment.slot)
	];
	const uniqueSlugs = [...new Set(orderedSlugs)];

	const slots = uniqueSlugs.map((slot) => ({
		slot,
		slotLabel: labelForSlug(slot),
		assignment: bySlot.get(slot) ?? null
	}));

	return {
		planDate,
		timezone,
		dailyPlan: plan,
		slots,
		assignments: assignmentRows.map((row) => ({
			...row.assignment,
			slotLabel: labelForSlug(row.assignment.slot),
			item: row.item,
			task: row.task
		})),
		dueReviews,
		summary7d,
		categories
	};
}

export async function recordPrepAttempt(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		prepItemId: string;
		prepAssignmentId?: string | null;
		responseText?: string | null;
		revealedAnswer?: boolean;
		followUpNotes?: string | null;
		resultStatus?: PrepResultStatus;
		confidence: number;
		evidenceId?: string | null;
		evidenceNote?: string | null;
		minutesSpent?: number | null;
		markTaskDone?: boolean;
	}
) {
	// UI-only completion: assistant actors cannot record owner practice completion attempts
	if (actor.actorType === 'tris') {
		throw new DomainError(
			'FORBIDDEN',
			'Assistant integrations cannot complete owner preparation practice.'
		);
	}

	const trimmedKey = input.prepItemId.trim();
	const itemWhere = UUID_RE.test(trimmedKey)
		? and(eq(prepItems.id, trimmedKey), eq(prepItems.userId, actor.userId))
		: and(eq(prepItems.stableId, trimmedKey.toUpperCase()), eq(prepItems.userId, actor.userId));

	const item = (await db.select().from(prepItems).where(itemWhere).limit(1))[0];
	if (!item) {
		throw new DomainError('NOT_FOUND', 'Preparation item not found for this workspace owner.');
	}

	if (input.prepAssignmentId) {
		const assignment = (
			await db
				.select()
				.from(prepAssignments)
				.where(
					and(
						eq(prepAssignments.id, input.prepAssignmentId),
						eq(prepAssignments.userId, actor.userId)
					)
				)
				.limit(1)
		)[0];
		if (!assignment) {
			throw new DomainError('NOT_FOUND', 'Preparation assignment not found.');
		}
	}

	if (input.evidenceId) {
		const ev = (
			await db
				.select({ id: careerEvidence.id })
				.from(careerEvidence)
				.where(
					and(eq(careerEvidence.id, input.evidenceId), eq(careerEvidence.userId, actor.userId))
				)
				.limit(1)
		)[0];
		if (!ev) {
			throw new DomainError('NOT_FOUND', 'Linked career evidence not found.');
		}
	}

	const prefs = await getUserPreferences(db, actor.userId);
	const nowIso = new Date().toISOString();
	const practiceDate = formatDateInZone(new Date(), prefs.timezone);
	const resultStatus: PrepResultStatus = input.resultStatus ?? 'completed';

	// Short-interval spaced review schedule
	let nextNeedsReview = false;
	let nextReviewDueDate: string | null = null;
	if (resultStatus === 'needs_review' || resultStatus === 'partial' || input.confidence <= 2) {
		nextNeedsReview = true;
		nextReviewDueDate = addDaysToIsoDate(practiceDate, 1);
	} else if (input.confidence === 3) {
		nextNeedsReview = true;
		nextReviewDueDate = addDaysToIsoDate(practiceDate, 3);
	}

	const attemptId = crypto.randomUUID();
	const [attempt] = await db
		.insert(prepAttempts)
		.values({
			id: attemptId,
			userId: actor.userId,
			prepItemId: item.id,
			prepAssignmentId: input.prepAssignmentId ?? null,
			contentVersion: item.contentVersion,
			practiceDate,
			responseText: input.responseText?.trim() || null,
			revealedAnswer: Boolean(input.revealedAnswer),
			followUpNotes: input.followUpNotes?.trim() || null,
			resultStatus,
			confidence: input.confidence,
			reviewDueDate: nextReviewDueDate,
			evidenceId: input.evidenceId ?? item.evidenceId ?? null,
			evidenceNote: input.evidenceNote?.trim() || null,
			minutesSpent: input.minutesSpent ?? item.estimatedMinutes,
			createdAt: nowIso
		})
		.returning();

	await db
		.update(prepItems)
		.set({
			needsReview: nextNeedsReview,
			reviewDueDate: nextReviewDueDate,
			lastAttemptedAt: nowIso,
			lastConfidence: input.confidence,
			lastResult: resultStatus,
			evidenceId: input.evidenceId !== undefined ? input.evidenceId : item.evidenceId,
			version: item.version + 1,
			updatedAt: nowIso
		})
		.where(and(eq(prepItems.id, item.id), eq(prepItems.userId, actor.userId)));

	// Complete linked task cleanly for today's matching assignment when owner submits
	if (input.markTaskDone !== false) {
		const assignmentFilter = input.prepAssignmentId
			? and(
					eq(prepAssignments.userId, actor.userId),
					eq(prepAssignments.id, input.prepAssignmentId)
				)
			: and(
					eq(prepAssignments.userId, actor.userId),
					eq(prepAssignments.prepItemId, item.id),
					eq(prepAssignments.planDate, practiceDate)
				);
		const matchingAssignment = (
			await db.select().from(prepAssignments).where(assignmentFilter).limit(1)
		)[0];
		if (matchingAssignment) {
			const linkedTask = (
				await db
					.select()
					.from(tasks)
					.where(and(eq(tasks.id, matchingAssignment.taskId), eq(tasks.userId, actor.userId)))
					.limit(1)
			)[0];
			if (linkedTask && linkedTask.status !== 'done') {
				await updateTask(db, actor, linkedTask.id, {
					status: 'done',
					expectedVersion: linkedTask.version
				});
			}
		}
	}

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'prep_attempt.create',
		entityType: 'prep_attempt',
		entityId: attemptId,
		requestId: actor.requestId,
		after: {
			stableId: item.stableId,
			contentVersion: item.contentVersion,
			practiceDate,
			confidence: input.confidence,
			resultStatus,
			needsReview: nextNeedsReview,
			reviewDueDate: nextReviewDueDate
		}
	});

	return attempt;
}

export async function setPrepItemArchived(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	idOrStableId: string,
	archived: boolean,
	expectedVersion?: number
) {
	const trimmed = idOrStableId.trim();
	const whereCondition = UUID_RE.test(trimmed)
		? and(eq(prepItems.userId, actor.userId), eq(prepItems.id, trimmed))
		: and(eq(prepItems.userId, actor.userId), eq(prepItems.stableId, trimmed.toUpperCase()));

	const existing = (await db.select().from(prepItems).where(whereCondition).limit(1))[0];
	if (!existing) {
		throw new DomainError('NOT_FOUND', 'Preparation item not found.');
	}
	if (expectedVersion !== undefined && expectedVersion !== existing.version) {
		throw new DomainError('CONFLICT', 'Preparation item version conflict.');
	}

	const nowIso = new Date().toISOString();
	const [updated] = await db
		.update(prepItems)
		.set({
			isArchived: archived,
			archivedAt: archived ? nowIso : null,
			version: existing.version + 1,
			updatedAt: nowIso
		})
		.where(
			and(
				eq(prepItems.id, existing.id),
				eq(prepItems.userId, actor.userId),
				eq(prepItems.version, existing.version)
			)
		)
		.returning();

	if (!updated) {
		throw new DomainError('CONFLICT', 'Preparation item version conflict.');
	}

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: archived ? 'prep_item.archive' : 'prep_item.restore',
		entityType: 'prep_item',
		entityId: existing.id,
		requestId: actor.requestId,
		before: { isArchived: existing.isArchived, version: existing.version },
		after: { isArchived: archived, version: updated.version }
	});

	return updated;
}

export async function getPracticeSummary(
	db: DbClient,
	userId: string,
	range: '7d' | '30d' | '60d' | '90d' | 'all' = '30d',
	knownTimezone?: string,
	preloaded?: {
		categories?: PrepCategoryInfo[];
		items?: Array<typeof prepItems.$inferSelect>;
	}
) {
	const timezone = knownTimezone ?? (await getUserPreferences(db, userId)).timezone;
	const today = formatDateInZone(new Date(), timezone);
	const { weekStart } = getIsoWeekBounds(today);

	const cutoffDate =
		range === '7d'
			? addDaysToIsoDate(today, -6)
			: range === '30d'
				? addDaysToIsoDate(today, -29)
				: range === '60d'
					? addDaysToIsoDate(today, -59)
					: range === '90d'
						? addDaysToIsoDate(today, -89)
						: null;

	const sixWeekStart = addDaysToIsoDate(weekStart, -5 * 7);
	const heatmapStart = addDaysToIsoDate(today, -29);
	const trendCutoff = cutoffDate && cutoffDate < sixWeekStart ? cutoffDate : sixWeekStart;
	const fullAttemptFloor = trendCutoff < heatmapStart ? trendCutoff : heatmapStart;

	const rangeConditions = [eq(prepAttempts.userId, userId), lte(prepAttempts.practiceDate, today)];
	if (cutoffDate) {
		rangeConditions.push(gte(prepAttempts.practiceDate, cutoffDate));
	}

	const [allItems, categories, attemptsInRange, attemptsRecentWindow] = await Promise.all([
		preloaded?.items !== undefined
			? Promise.resolve(preloaded.items)
			: db.select().from(prepItems).where(eq(prepItems.userId, userId)),
		preloaded?.categories !== undefined
			? Promise.resolve(preloaded.categories)
			: listPrepCategories(db, userId),
		db
			.select({
				attempt: prepAttempts,
				category: prepItems.category,
				stableId: prepItems.stableId
			})
			.from(prepAttempts)
			.innerJoin(prepItems, eq(prepAttempts.prepItemId, prepItems.id))
			.where(and(...rangeConditions))
			.orderBy(desc(prepAttempts.createdAt)),
		db
			.select({
				practiceDate: prepAttempts.practiceDate,
				prepItemId: prepAttempts.prepItemId
			})
			.from(prepAttempts)
			.where(
				and(
					eq(prepAttempts.userId, userId),
					gte(prepAttempts.practiceDate, fullAttemptFloor),
					lte(prepAttempts.practiceDate, today)
				)
			)
	]);

	const activeItems = allItems.filter((i) => !i.isArchived);
	const uniqueItemIds = new Set(attemptsInRange.map((r) => r.attempt.prepItemId));
	const totalConfidence = attemptsInRange.reduce((acc, r) => acc + r.attempt.confidence, 0);
	const avgConfidence =
		attemptsInRange.length > 0
			? Math.round((totalConfidence / attemptsInRange.length) * 10) / 10
			: 0;

	const byCategory: Record<
		string,
		{ itemsTotal: number; practiced: number; attempts: number; needsReview: number }
	> = {};
	for (const cat of categories) {
		byCategory[cat.slug] = { itemsTotal: 0, practiced: 0, attempts: 0, needsReview: 0 };
	}

	const ensureCat = (cat: string) => {
		if (!byCategory[cat]) {
			byCategory[cat] = { itemsTotal: 0, practiced: 0, attempts: 0, needsReview: 0 };
		}
		return byCategory[cat];
	};

	for (const item of activeItems) {
		const bucket = ensureCat(item.category);
		bucket.itemsTotal += 1;
		if (item.lastAttemptedAt) bucket.practiced += 1;
		if (item.needsReview) bucket.needsReview += 1;
	}
	for (const row of attemptsInRange) {
		const bucket = ensureCat(row.category);
		bucket.attempts += 1;
	}

	const categoryBreakdown = Object.entries(byCategory).map(([slug, stat]) => ({
		slug,
		label:
			categories.find((c) => c.slug === slug)?.label ?? SLOT_LABELS[slug as PrepCategory] ?? slug,
		...stat
	}));

	// True full 6-week practice trend (independent of 7d/30d summary cutoff; marks partial current week)
	const weeklyPracticeTrend: Array<{
		weekStart: string;
		weekEnd: string;
		label: string;
		count: number;
		isCurrentWeek: boolean;
		isPartialWeek: boolean;
	}> = [];
	for (let w = 5; w >= 0; w -= 1) {
		const wStart = addDaysToIsoDate(weekStart, -w * 7);
		const wEnd = addDaysToIsoDate(wStart, 6);
		const countVal = attemptsRecentWindow.filter(
			(r) => r.practiceDate >= wStart && r.practiceDate <= wEnd
		).length;
		weeklyPracticeTrend.push({
			weekStart: wStart,
			weekEnd: wEnd,
			label: wStart.slice(5),
			count: countVal,
			isCurrentWeek: w === 0,
			isPartialWeek: wEnd > today
		});
	}

	// Exact 30-day calendar heatmap anchored to today in user timezone
	const attemptsByDay = new Map<string, { attemptsCount: number; itemIds: Set<string> }>();
	for (const row of attemptsRecentWindow) {
		if (row.practiceDate < heatmapStart || row.practiceDate > today) continue;
		let bucket = attemptsByDay.get(row.practiceDate);
		if (!bucket) {
			bucket = { attemptsCount: 0, itemIds: new Set() };
			attemptsByDay.set(row.practiceDate, bucket);
		}
		bucket.attemptsCount += 1;
		bucket.itemIds.add(row.prepItemId);
	}

	const heatmap30d: Array<{
		date: string;
		attemptsCount: number;
		uniqueItemsCount: number;
		dayOfWeek: number;
		isToday: boolean;
	}> = [];
	for (let offset = 29; offset >= 0; offset -= 1) {
		const dStr = addDaysToIsoDate(today, -offset);
		const [y, m, d] = dStr.split('-').map(Number);
		const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
		const entry = attemptsByDay.get(dStr);
		heatmap30d.push({
			date: dStr,
			attemptsCount: entry?.attemptsCount ?? 0,
			uniqueItemsCount: entry?.itemIds.size ?? 0,
			dayOfWeek,
			isToday: dStr === today
		});
	}

	// Genuine confidence delta only when >= 4 attempts span >= 2 distinct dates in chronological order
	const chronological = [...attemptsInRange].reverse();
	const distinctDates = new Set(chronological.map((r) => r.attempt.practiceDate));
	let confidenceDelta: {
		delta: number;
		earlierAvg: number;
		recentAvg: number;
		sampleCount: number;
	} | null = null;
	if (chronological.length >= 4 && distinctDates.size >= 2) {
		const mid = Math.floor(chronological.length / 2);
		const firstHalf = chronological.slice(0, mid);
		const secondHalf = chronological.slice(mid);
		const earlierAvg =
			Math.round(
				(firstHalf.reduce((s, r) => s + r.attempt.confidence, 0) / firstHalf.length) * 10
			) / 10;
		const recentAvg =
			Math.round(
				(secondHalf.reduce((s, r) => s + r.attempt.confidence, 0) / secondHalf.length) * 10
			) / 10;
		confidenceDelta = {
			delta: Math.round((recentAvg - earlierAvg) * 10) / 10,
			earlierAvg,
			recentAvg,
			sampleCount: chronological.length
		};
	}

	// True uncapped review-due total separate from the 12-item preview list
	const allDueReviews = activeItems
		.filter((i) => i.needsReview && (!i.reviewDueDate || i.reviewDueDate <= today))
		.sort((a, b) => (a.reviewDueDate ?? today).localeCompare(b.reviewDueDate ?? today));

	return {
		range,
		today,
		timezone,
		totalItems: activeItems.length,
		archivedItems: allItems.length - activeItems.length,
		totalAttempts: attemptsInRange.length,
		uniqueItemsPracticed: uniqueItemIds.size,
		practicedOverallCount: activeItems.filter((i) => Boolean(i.lastAttemptedAt)).length,
		needsReviewCount: activeItems.filter((i) => i.needsReview).length,
		dueReviewCount: allDueReviews.length,
		strongCount: attemptsInRange.filter(
			(r) => r.attempt.resultStatus === 'strong' || r.attempt.confidence >= 4
		).length,
		avgConfidence,
		confidenceDelta,
		byCategory,
		categoryBreakdown,
		weeklyPracticeTrend,
		heatmap30d,
		dueReviewItems: allDueReviews.slice(0, 12)
	};
}

/**
 * Selects up to 4 non-archived preparation items (one per slot: behavioral, technical, english, coding),
 * prioritizing weak answers whose short-interval review is due, then earliest unattempted day.
 */
export async function selectDailyPreparationCandidates(
	db: DbClient,
	userId: string,
	targetDate: string
): Promise<Array<typeof prepItems.$inferSelect>> {
	const [items, categories] = await Promise.all([
		db
			.select()
			.from(prepItems)
			.where(and(eq(prepItems.userId, userId), eq(prepItems.isArchived, false)))
			.orderBy(asc(prepItems.dayNumber), asc(prepItems.stableId)),
		listPrepCategories(db, userId)
	]);

	if (items.length === 0) return [];

	const dailySlots = categories.filter((c) => c.includeInDaily).map((c) => c.slug);
	const chosen: Array<typeof prepItems.$inferSelect> = [];
	for (const slot of dailySlots) {
		const pool = items.filter((item) => item.category === slot);
		if (pool.length === 0) continue;

		// 1. Weak answer ready for spaced review
		const dueReview = pool
			.filter(
				(item) => item.needsReview && (!item.reviewDueDate || item.reviewDueDate <= targetDate)
			)
			.sort((a, b) =>
				(a.reviewDueDate ?? targetDate).localeCompare(b.reviewDueDate ?? targetDate)
			)[0];
		if (dueReview) {
			chosen.push(dueReview);
			continue;
		}

		// 2. Earliest unattempted item
		const nextUnattempted = pool.find((item) => !item.lastAttemptedAt);
		if (nextUnattempted) {
			chosen.push(nextUnattempted);
			continue;
		}

		// 3. Oldest attempted item so daily practice stays fresh even after finishing day 30
		const oldestPracticed = [...pool].sort((a, b) =>
			(a.lastAttemptedAt ?? '').localeCompare(b.lastAttemptedAt ?? '')
		)[0];
		if (oldestPracticed) {
			chosen.push(oldestPracticed);
		}
	}

	return chosen;
}

export async function ensurePrepTaskForSlot(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	params: {
		planDate: string;
		item: typeof prepItems.$inferSelect;
	}
) {
	const slot = params.item.category as PrepCategory;
	const dedupKey = `prep:${params.planDate}:${slot}`;
	const nowIso = new Date().toISOString();
	const prefix = params.item.needsReview ? 'Review' : 'Prep';
	const taskTitle = `${prefix} [${params.item.stableId}]: ${params.item.theme}`;
	const taskReason = `${SLOT_LABELS[slot] ?? params.item.theme ?? slot} · Day ${params.item.dayNumber} · ${params.item.title}`;

	const existingTask = (
		await db
			.select()
			.from(tasks)
			.where(and(eq(tasks.userId, actor.userId), eq(tasks.dedupKey, dedupKey)))
			.limit(1)
	)[0];

	if (existingTask) {
		if (existingTask.status === 'done') {
			return existingTask;
		}
		const [updatedTask] = await db
			.update(tasks)
			.set({
				title: taskTitle,
				linkedEntityType: 'prep_item',
				linkedEntityId: params.item.id,
				reason: taskReason,
				estimatedMinutes: params.item.estimatedMinutes,
				version: existingTask.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(tasks.id, existingTask.id), eq(tasks.userId, actor.userId)))
			.returning();
		return updatedTask ?? existingTask;
	}

	const insertedTask = await db
		.insert(tasks)
		.values({
			id: crypto.randomUUID(),
			userId: actor.userId,
			title: taskTitle,
			kind: 'practice',
			linkedEntityType: 'prep_item',
			linkedEntityId: params.item.id,
			dueDate: params.planDate,
			priority: params.item.needsReview ? 1 : 2,
			reason: taskReason,
			estimatedMinutes: params.item.estimatedMinutes,
			status: 'open',
			generatedBy: actor.actorType,
			dedupKey,
			createdAt: nowIso,
			updatedAt: nowIso
		})
		.onConflictDoNothing()
		.returning();

	return (
		insertedTask[0] ??
		(
			await db
				.select()
				.from(tasks)
				.where(and(eq(tasks.userId, actor.userId), eq(tasks.dedupKey, dedupKey)))
				.limit(1)
		)[0]
	);
}

export async function linkPrepAssignmentToPlan(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	params: {
		plan: typeof dailyPlans.$inferSelect;
		item: typeof prepItems.$inferSelect;
		taskRecord: typeof tasks.$inferSelect;
	}
) {
	const slot = params.item.category as PrepCategory;
	const nowIso = new Date().toISOString();

	const existingAssign = (
		await db
			.select()
			.from(prepAssignments)
			.where(
				and(
					eq(prepAssignments.userId, actor.userId),
					eq(prepAssignments.planDate, params.plan.planDate),
					eq(prepAssignments.slot, slot)
				)
			)
			.limit(1)
	)[0];

	if (existingAssign) {
		if (params.taskRecord.status === 'done') {
			return existingAssign;
		}
		const [updated] = await db
			.update(prepAssignments)
			.set({
				dailyPlanId: params.plan.id,
				prepItemId: params.item.id,
				taskId: params.taskRecord.id,
				assignedBy: actor.actorType,
				updatedAt: nowIso
			})
			.where(
				and(eq(prepAssignments.id, existingAssign.id), eq(prepAssignments.userId, actor.userId))
			)
			.returning();
		return updated ?? existingAssign;
	}

	const [inserted] = await db
		.insert(prepAssignments)
		.values({
			id: crypto.randomUUID(),
			userId: actor.userId,
			dailyPlanId: params.plan.id,
			planDate: params.plan.planDate,
			slot,
			prepItemId: params.item.id,
			taskId: params.taskRecord.id,
			assignedBy: actor.actorType,
			createdAt: nowIso,
			updatedAt: nowIso
		})
		.onConflictDoNothing()
		.returning();

	return (
		inserted ??
		(
			await db
				.select()
				.from(prepAssignments)
				.where(
					and(
						eq(prepAssignments.userId, actor.userId),
						eq(prepAssignments.planDate, params.plan.planDate),
						eq(prepAssignments.slot, slot)
					)
				)
				.limit(1)
		)[0]
	);
}

export async function assignPrepSlotToPlan(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	params: {
		plan: typeof dailyPlans.$inferSelect;
		item: typeof prepItems.$inferSelect;
	}
) {
	const taskRecord = await ensurePrepTaskForSlot(db, actor, {
		planDate: params.plan.planDate,
		item: params.item
	});
	const assignment = await linkPrepAssignmentToPlan(db, actor, {
		plan: params.plan,
		item: params.item,
		taskRecord
	});
	return { assignment, task: taskRecord };
}

export async function upsertPreparationAssignments(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		date: string;
		stableIds: string[];
		operationId: string;
		expectedVersion?: number;
	}
) {
	const normalizedStableIds = [...new Set(input.stableIds.map((s) => s.trim().toUpperCase()))];
	const requestHash = hashRequestPayload({
		date: input.date,
		stableIds: normalizedStableIds,
		expectedVersion: input.expectedVersion
	});

	const existingOp = await findIdempotencyRecord(
		db,
		actor.userId,
		'prep_assignments:upsert',
		input.operationId
	);
	if (existingOp) {
		if (existingOp.requestHash !== requestHash) {
			throw new DomainError(
				'CONFLICT',
				'operationId reused with different preparation assignment arguments.'
			);
		}
		return JSON.parse(existingOp.responseBodyJson) as Awaited<
			ReturnType<typeof getPreparationToday>
		>;
	}

	const matchedItems = await db
		.select()
		.from(prepItems)
		.where(
			and(
				eq(prepItems.userId, actor.userId),
				eq(prepItems.isArchived, false),
				inArray(prepItems.stableId, normalizedStableIds)
			)
		);

	if (matchedItems.length !== normalizedStableIds.length) {
		throw new DomainError(
			'NOT_FOUND',
			'One or more preparation stableIds do not exist or are archived for this owner.'
		);
	}

	const slotsSeen = new Set<string>();
	for (const item of matchedItems) {
		if (slotsSeen.has(item.category)) {
			throw new DomainError(
				'VALIDATION',
				`Multiple preparation items selected for slot "${item.category}"; at most one per slot is allowed.`
			);
		}
		slotsSeen.add(item.category);
	}

	const persisted = await getPersistedDailyPlan(db, actor.userId, input.date);
	if (persisted.plan) {
		if (input.expectedVersion === undefined || input.expectedVersion !== persisted.plan.version) {
			throw new DomainError(
				'CONFLICT',
				`Daily plan version conflict (expected ${persisted.plan.version}).`
			);
		}
	} else if (input.expectedVersion !== undefined) {
		throw new DomainError('CONFLICT', 'Daily plan does not exist yet for expectedVersion.');
	}

	const baseTaskIds = persisted.plan ? (JSON.parse(persisted.plan.taskIdsJson) as string[]) : [];
	let activePlan = persisted.plan;
	if (!activePlan) {
		activePlan = await upsertDailyPlan(db, actor, {
			planDate: input.date,
			objective: `Daily preparation & career moves for ${input.date}`,
			taskIds: [],
			rationale: 'Initialized daily plan for preparation assignments.'
		});
	}

	const assignedTaskIds: string[] = [];
	for (const item of matchedItems) {
		const { task } = await assignPrepSlotToPlan(db, actor, {
			plan: activePlan,
			item
		});
		assignedTaskIds.push(task.id);
	}

	const mergedIds = [...new Set([...assignedTaskIds, ...baseTaskIds])];
	await upsertDailyPlan(db, actor, {
		planDate: input.date,
		objective: activePlan.objective,
		taskIds: mergedIds,
		rationale: activePlan.rationale,
		expectedVersion: activePlan.version
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'prep_assignments.upsert',
		entityType: 'daily_plan',
		entityId: activePlan.id,
		requestId: actor.requestId,
		after: { planDate: input.date, stableIds: normalizedStableIds }
	});

	const snapshot = await getPreparationToday(db, actor.userId, input.date);
	await saveIdempotencyRecord(db, {
		userId: actor.userId,
		routeKey: 'prep_assignments:upsert',
		idempotencyKey: input.operationId,
		requestHash,
		responseStatus: 200,
		responseBody: snapshot
	});

	return snapshot;
}
