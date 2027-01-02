import { and, asc, count, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import {
	resumeShares,
	resumeVersions,
	resumes,
	type ActorType,
	type ResumeVersionSource
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { randomToken, sha256Hex } from '../auth/crypto';
import { computeSnapshotHash } from '#lib/resume/hash';
import {
	normalizeResumeContent,
	normalizeResumeStyle,
	normalizeResumeSnapshot,
	ResumeSnapshotSchema,
	type ResumeContent,
	type ResumeSnapshot,
	type ResumeStyle
} from '#lib/resume/schema';
import { DomainError } from './errors';

export interface ResumeActor {
	userId: string;
	actorType: ActorType;
	actorId: string;
	requestId: string;
}

export interface ResumeRecord {
	id: string;
	userId: string;
	title: string;
	company: string;
	tags: string;
	content: ResumeContent;
	style: ResumeStyle;
	contentHash: string;
	version: number;
	createdAt: string;
	updatedAt: string;
}

export interface ResumeMeta {
	id: string;
	title: string;
	company: string;
	tags: string;
	name: string | null;
	role: string | null;
	tpl: string | null;
	contentHash: string;
	version: number;
	createdAt: string;
	updatedAt: string;
}

function parseRecord(row: typeof resumes.$inferSelect): ResumeRecord {
	let content: ResumeContent;
	let style: ResumeStyle;
	try {
		content = normalizeResumeContent(JSON.parse(row.contentJson) as unknown);
	} catch {
		content = normalizeResumeContent(null);
	}
	try {
		style = normalizeResumeStyle(JSON.parse(row.styleJson) as unknown);
	} catch {
		style = normalizeResumeStyle(null);
	}
	return {
		id: row.id,
		userId: row.userId,
		title: row.title,
		company: row.company,
		tags: row.tags,
		content,
		style,
		contentHash: row.contentHash,
		version: row.version,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt
	};
}

export function snapshotOf(record: ResumeRecord): ResumeSnapshot {
	return {
		title: record.title,
		company: record.company,
		tags: record.tags,
		content: record.content,
		style: record.style
	};
}

async function audit(
	db: DbClient,
	actor: ResumeActor,
	action: string,
	entityId: string,
	after?: unknown
) {
	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action,
		entityType: 'resume',
		entityId,
		requestId: actor.requestId,
		after
	});
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

export async function listResumesMeta(
	db: DbClient,
	userId: string,
	options: {
		q?: string;
		company?: string;
		sort?: 'recent' | 'alpha';
		page?: number;
		limit?: number;
	} = {}
): Promise<{ resumes: ResumeMeta[]; total: number; page: number; limit: number }> {
	const limit = Math.min(50, Math.max(1, options.limit ?? 24));
	const page = Math.max(1, options.page ?? 1);
	const conditions = [eq(resumes.userId, userId)];

	const q = options.q?.trim();
	if (q) {
		const term = `%${q}%`;
		conditions.push(
			or(
				like(resumes.title, term),
				like(resumes.company, term),
				like(resumes.tags, term),
				sql`json_extract(${resumes.contentJson}, '$.name') LIKE ${term}`
			)!
		);
	}
	if (options.company && options.company !== 'all') {
		conditions.push(eq(resumes.company, options.company));
	}

	const where = and(...conditions);
	const order =
		options.sort === 'alpha' ? [asc(sql`lower(${resumes.title})`)] : [desc(resumes.updatedAt)];

	const [rows, totalRow] = await Promise.all([
		db
			.select({
				id: resumes.id,
				title: resumes.title,
				company: resumes.company,
				tags: resumes.tags,
				name: sql<string | null>`json_extract(${resumes.contentJson}, '$.name')`,
				role: sql<string | null>`json_extract(${resumes.contentJson}, '$.role')`,
				tpl: sql<string | null>`json_extract(${resumes.styleJson}, '$.tpl')`,
				contentHash: resumes.contentHash,
				version: resumes.version,
				createdAt: resumes.createdAt,
				updatedAt: resumes.updatedAt
			})
			.from(resumes)
			.where(where)
			.orderBy(...order)
			.limit(limit)
			.offset((page - 1) * limit),
		db.select({ c: count() }).from(resumes).where(where)
	]);

	return { resumes: rows, total: Number(totalRow[0]?.c ?? 0), page, limit };
}

/** Meta list plus full content/style for the visible page (library thumbnails). */
export async function listResumesForLibrary(
	db: DbClient,
	userId: string,
	options: Parameters<typeof listResumesMeta>[2] = {}
) {
	const { resumes: metas, total, page, limit } = await listResumesMeta(db, userId, options);
	const ids = metas.map((m) => m.id);
	const full =
		ids.length > 0
			? await db
					.select()
					.from(resumes)
					.where(and(eq(resumes.userId, userId), inArray(resumes.id, ids)))
			: [];
	const byId = new Map(full.map((row) => [row.id, parseRecord(row)]));
	return {
		resumes: metas.map((meta) => {
			const record = byId.get(meta.id);
			return record
				? { ...meta, content: record.content, style: record.style }
				: { ...meta, content: null, style: null };
		}),
		total,
		page,
		limit
	};
}

export async function getResume(
	db: DbClient,
	userId: string,
	resumeId: string
): Promise<ResumeRecord | null> {
	const [row] = await db
		.select()
		.from(resumes)
		.where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
		.limit(1);
	return row ? parseRecord(row) : null;
}

export async function resumeExists(
	db: DbClient,
	userId: string,
	resumeId: string
): Promise<boolean> {
	const [row] = await db
		.select({ id: resumes.id })
		.from(resumes)
		.where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
		.limit(1);
	return Boolean(row);
}

/** Distinct companies present in the library (for the filter dropdown). */
export async function listResumeCompanies(db: DbClient, userId: string): Promise<string[]> {
	const rows = await db
		.selectDistinct({ company: resumes.company })
		.from(resumes)
		.where(and(eq(resumes.userId, userId), sql`${resumes.company} <> ''`))
		.orderBy(asc(resumes.company));
	return rows.map((r) => r.company);
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export async function createResume(
	db: DbClient,
	actor: ResumeActor,
	input: Partial<ResumeSnapshot> & { content?: ResumeContent; style?: ResumeStyle } = {}
): Promise<ResumeRecord> {
	const validated = ResumeSnapshotSchema.parse({
		title: input.title ?? 'Untitled resume',
		company: input.company ?? '',
		tags: input.tags ?? '',
		content: input.content ?? {},
		style: input.style ?? {}
	});
	const now = new Date().toISOString();
	const [created] = await db
		.insert(resumes)
		.values({
			id: crypto.randomUUID(),
			userId: actor.userId,
			title: validated.title,
			company: validated.company,
			tags: validated.tags,
			contentJson: JSON.stringify(validated.content),
			styleJson: JSON.stringify(validated.style),
			contentHash: computeSnapshotHash(validated),
			version: 1,
			createdAt: now,
			updatedAt: now
		})
		.returning();
	await audit(db, actor, 'resume.create', created.id, {
		title: validated.title,
		company: validated.company,
		tpl: validated.style.tpl
	});
	return parseRecord(created);
}

export async function duplicateResume(
	db: DbClient,
	actor: ResumeActor,
	sourceId: string,
	options: { title?: string; company?: string } = {}
): Promise<ResumeRecord> {
	const source = await getResume(db, actor.userId, sourceId);
	if (!source) throw new DomainError('NOT_FOUND', 'Source resume not found.');
	const created = await createResume(db, actor, {
		title: options.title?.trim() || `${source.title} copy`,
		company: options.company ?? source.company,
		tags: source.tags,
		content: source.content,
		style: source.style
	});
	await audit(db, actor, 'resume.duplicate', created.id, { sourceId: source.id });
	return created;
}

interface UpdateResult {
	snapshot: ResumeSnapshot;
	contentHash: string;
	version: number;
	changed: boolean;
}

/**
 * Apply a snapshot with hash dedup (identical ⇒ no write, no version bump)
 * and optimistic locking (expectedVersion mismatch ⇒ CONFLICT).
 */
async function applySnapshot(
	db: DbClient,
	userId: string,
	resumeId: string,
	snapshotInput: ResumeSnapshot,
	expectedVersion?: number
): Promise<UpdateResult> {
	const [light] = await db
		.select({
			id: resumes.id,
			contentHash: resumes.contentHash,
			version: resumes.version
		})
		.from(resumes)
		.where(and(eq(resumes.id, resumeId), eq(resumes.userId, userId)))
		.limit(1);
	if (!light) throw new DomainError('NOT_FOUND', 'Resume not found.');

	const merged = ResumeSnapshotSchema.parse(snapshotInput);
	const nextHash = computeSnapshotHash(merged);
	if (nextHash === light.contentHash) {
		return {
			snapshot: merged,
			contentHash: light.contentHash,
			version: light.version,
			changed: false
		};
	}

	if (expectedVersion !== undefined && expectedVersion !== light.version) {
		throw new DomainError(
			'CONFLICT',
			'This resume was changed elsewhere since you opened it. Reload before saving again.'
		);
	}

	const [updated] = await db
		.update(resumes)
		.set({
			title: merged.title,
			company: merged.company,
			tags: merged.tags,
			contentJson: JSON.stringify(merged.content),
			styleJson: JSON.stringify(merged.style),
			contentHash: nextHash,
			version: light.version + 1,
			updatedAt: new Date().toISOString()
		})
		.where(
			and(eq(resumes.id, resumeId), eq(resumes.userId, userId), eq(resumes.version, light.version))
		)
		.returning({ id: resumes.id });
	if (!updated) {
		throw new DomainError('CONFLICT', 'Resume was updated concurrently. Reload and retry.');
	}
	return { snapshot: merged, contentHash: nextHash, version: light.version + 1, changed: true };
}

export async function updateResume(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string,
	input: Partial<ResumeSnapshot> & { expectedVersion?: number }
): Promise<UpdateResult> {
	const isFullSnapshot =
		input.title !== undefined &&
		input.company !== undefined &&
		input.tags !== undefined &&
		input.content !== undefined &&
		input.style !== undefined;

	let base: ResumeSnapshot;
	if (isFullSnapshot) {
		base = {
			title: input.title as string,
			company: input.company as string,
			tags: input.tags as string,
			content: normalizeResumeContent(input.content),
			style: normalizeResumeStyle(input.style)
		};
	} else {
		const existing = await getResume(db, actor.userId, resumeId);
		if (!existing) throw new DomainError('NOT_FOUND', 'Resume not found.');
		base = {
			title: input.title ?? existing.title,
			company: input.company ?? existing.company,
			tags: input.tags ?? existing.tags,
			content:
				input.content !== undefined ? normalizeResumeContent(input.content) : existing.content,
			style: input.style !== undefined ? normalizeResumeStyle(input.style) : existing.style
		};
	}

	const result = await applySnapshot(db, actor.userId, resumeId, base, input.expectedVersion);
	if (result.changed) {
		await audit(db, actor, 'resume.update', resumeId, {
			title: result.snapshot.title,
			company: result.snapshot.company,
			tpl: result.snapshot.style.tpl,
			version: result.version
		});
	}
	return result;
}

export async function deleteResume(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string
): Promise<ResumeSnapshot | null> {
	const existing = await getResume(db, actor.userId, resumeId);
	if (!existing) throw new DomainError('NOT_FOUND', 'Resume not found.');
	const [deleted] = await db
		.delete(resumes)
		.where(and(eq(resumes.id, resumeId), eq(resumes.userId, actor.userId)))
		.returning({ id: resumes.id });
	if (!deleted) throw new DomainError('NOT_FOUND', 'Resume not found.');
	await audit(db, actor, 'resume.delete', resumeId, { title: existing.title });
	return snapshotOf(existing);
}

/* ------------------------------------------------------------------ */
/* Versions                                                            */
/* ------------------------------------------------------------------ */

export async function createResumeVersion(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string,
	source: ResumeVersionSource,
	label: string,
	snapshotInput: ResumeSnapshot
): Promise<{ id: string; createdAt: string }> {
	if (!(await resumeExists(db, actor.userId, resumeId))) {
		throw new DomainError('NOT_FOUND', 'Resume not found.');
	}
	const validated = ResumeSnapshotSchema.parse(snapshotInput);
	const createdAt = new Date().toISOString();
	const [created] = await db
		.insert(resumeVersions)
		.values({
			id: crypto.randomUUID(),
			resumeId,
			userId: actor.userId,
			source,
			label: label.slice(0, 120),
			snapshotJson: JSON.stringify(validated),
			createdAt
		})
		.returning({ id: resumeVersions.id });
	await audit(db, actor, 'resume.version_create', created.id, {
		resumeId,
		source,
		label: validated.title
	});

	// Retention: keep only the newest 50 versions per resume.
	try {
		await db
			.delete(resumeVersions)
			.where(
				and(
					eq(resumeVersions.resumeId, resumeId),
					sql`${resumeVersions.id} NOT IN (SELECT id FROM resume_versions WHERE resume_id = ${resumeId} ORDER BY created_at DESC LIMIT 50)`
				)
			);
	} catch {
		// Pruning is housekeeping; the version was already saved.
	}
	return { id: created.id, createdAt };
}

export async function listResumeVersionsMeta(
	db: DbClient,
	userId: string,
	resumeId: string,
	limit = 30
) {
	return db
		.select({
			id: resumeVersions.id,
			resumeId: resumeVersions.resumeId,
			userId: resumeVersions.userId,
			source: resumeVersions.source,
			label: resumeVersions.label,
			snapshotTitle: sql<string | null>`json_extract(${resumeVersions.snapshotJson}, '$.title')`,
			snapshotTpl: sql<string | null>`json_extract(${resumeVersions.snapshotJson}, '$.style.tpl')`,
			createdAt: resumeVersions.createdAt
		})
		.from(resumeVersions)
		.where(and(eq(resumeVersions.resumeId, resumeId), eq(resumeVersions.userId, userId)))
		.orderBy(desc(resumeVersions.createdAt))
		.limit(Math.min(100, Math.max(1, limit)));
}

export async function getResumeVersion(
	db: DbClient,
	userId: string,
	resumeId: string,
	versionId: string
): Promise<ResumeSnapshot | null> {
	const [row] = await db
		.select()
		.from(resumeVersions)
		.where(
			and(
				eq(resumeVersions.id, versionId),
				eq(resumeVersions.resumeId, resumeId),
				eq(resumeVersions.userId, userId)
			)
		)
		.limit(1);
	if (!row) return null;
	try {
		return normalizeResumeSnapshot(JSON.parse(row.snapshotJson) as unknown);
	} catch {
		return null;
	}
}

/** Restore a version: stash the current state first, then apply the snapshot. */
export async function restoreResumeVersion(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string,
	versionId: string
): Promise<{ snapshot: ResumeSnapshot; version: number; changed: boolean }> {
	const current = await getResume(db, actor.userId, resumeId);
	if (!current) throw new DomainError('NOT_FOUND', 'Resume not found.');
	const snapshot = await getResumeVersion(db, actor.userId, resumeId, versionId);
	if (!snapshot) throw new DomainError('NOT_FOUND', 'Version not found.');

	await createResumeVersion(db, actor, resumeId, 'restore', 'Before restore', snapshotOf(current));
	const result = await applySnapshot(db, actor.userId, resumeId, snapshot, current.version);
	await audit(db, actor, 'resume.version_restore', resumeId, { restoredVersionId: versionId });
	return { snapshot, version: result.version, changed: result.changed };
}

/* ------------------------------------------------------------------ */
/* Share links                                                         */
/* ------------------------------------------------------------------ */

export interface ShareSummary {
	id: string;
	resumeId: string;
	label: string;
	hasPassword: boolean;
	expiresAt: string | null;
	revokedAt: string | null;
	viewCount: number;
	lastViewedAt: string | null;
	createdAt: string;
}

export async function listShareLinks(db: DbClient, userId: string, resumeId: string) {
	const rows = await db
		.select({
			id: resumeShares.id,
			resumeId: resumeShares.resumeId,
			label: resumeShares.label,
			hasPassword: sql<number>`${resumeShares.passwordHash} IS NOT NULL`,
			expiresAt: resumeShares.expiresAt,
			revokedAt: resumeShares.revokedAt,
			viewCount: resumeShares.viewCount,
			lastViewedAt: resumeShares.lastViewedAt,
			createdAt: resumeShares.createdAt
		})
		.from(resumeShares)
		.where(and(eq(resumeShares.resumeId, resumeId), eq(resumeShares.userId, userId)))
		.orderBy(desc(resumeShares.createdAt));
	return rows.map((r): ShareSummary => ({ ...r, hasPassword: Boolean(r.hasPassword) }));
}

export async function createShareLink(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string,
	input: { label: string; expiresAt: string | null; passwordHash: string | null }
): Promise<{ share: ShareSummary; rawToken: string }> {
	if (!(await resumeExists(db, actor.userId, resumeId))) {
		throw new DomainError('NOT_FOUND', 'Resume not found.');
	}
	const rawToken = randomToken(32);
	const [created] = await db
		.insert(resumeShares)
		.values({
			id: crypto.randomUUID(),
			resumeId,
			userId: actor.userId,
			tokenHash: sha256Hex(rawToken),
			label: input.label.slice(0, 80) || 'Public link',
			passwordHash: input.passwordHash,
			expiresAt: input.expiresAt,
			revokedAt: null,
			viewCount: 0,
			lastViewedAt: null,
			createdAt: new Date().toISOString()
		})
		.returning();
	await audit(db, actor, 'resume.share_create', created.id, {
		resumeId,
		label: created.label,
		expiresAt: created.expiresAt,
		protected: Boolean(created.passwordHash)
	});
	return {
		rawToken,
		share: {
			id: created.id,
			resumeId: created.resumeId,
			label: created.label,
			hasPassword: Boolean(created.passwordHash),
			expiresAt: created.expiresAt,
			revokedAt: created.revokedAt,
			viewCount: created.viewCount,
			lastViewedAt: created.lastViewedAt,
			createdAt: created.createdAt
		}
	};
}

export async function setShareRevoked(
	db: DbClient,
	actor: ResumeActor,
	resumeId: string,
	shareId: string,
	revoked: boolean
): Promise<ShareSummary> {
	const [updated] = await db
		.update(resumeShares)
		.set({ revokedAt: revoked ? new Date().toISOString() : null })
		.where(
			and(
				eq(resumeShares.id, shareId),
				eq(resumeShares.resumeId, resumeId),
				eq(resumeShares.userId, actor.userId)
			)
		)
		.returning();
	if (!updated) throw new DomainError('NOT_FOUND', 'Share link not found.');
	await audit(db, actor, revoked ? 'resume.share_revoke' : 'resume.share_restore', updated.id, {
		resumeId
	});
	return {
		id: updated.id,
		resumeId: updated.resumeId,
		label: updated.label,
		hasPassword: Boolean(updated.passwordHash),
		expiresAt: updated.expiresAt,
		revokedAt: updated.revokedAt,
		viewCount: updated.viewCount,
		lastViewedAt: updated.lastViewedAt,
		createdAt: updated.createdAt
	};
}

/** Light share lookup by token hash — no resume blob read. */
export async function getShareByTokenHash(db: DbClient, tokenHash: string) {
	const [row] = await db
		.select()
		.from(resumeShares)
		.where(eq(resumeShares.tokenHash, tokenHash))
		.limit(1);
	return row ?? null;
}

export function shareIsActive(share: typeof resumeShares.$inferSelect | null): boolean {
	if (!share || share.revokedAt) return false;
	if (share.expiresAt && share.expiresAt <= new Date().toISOString()) return false;
	return true;
}

export async function getPublicResume(db: DbClient, resumeId: string) {
	const [row] = await db
		.select({
			id: resumes.id,
			title: resumes.title,
			contentJson: resumes.contentJson,
			styleJson: resumes.styleJson,
			updatedAt: resumes.updatedAt
		})
		.from(resumes)
		.where(eq(resumes.id, resumeId))
		.limit(1);
	if (!row) return null;
	return {
		id: row.id,
		title: row.title,
		content: normalizeResumeContent(safeJson(row.contentJson)),
		style: normalizeResumeStyle(safeJson(row.styleJson)),
		updatedAt: row.updatedAt
	};
}

export async function getResumeTitle(db: DbClient, resumeId: string): Promise<string | null> {
	const [row] = await db
		.select({ title: resumes.title })
		.from(resumes)
		.where(eq(resumes.id, resumeId))
		.limit(1);
	return row?.title ?? null;
}

export async function incrementShareView(db: DbClient, shareId: string) {
	await db
		.update(resumeShares)
		.set({
			viewCount: sql`${resumeShares.viewCount} + 1`,
			lastViewedAt: new Date().toISOString()
		})
		.where(eq(resumeShares.id, shareId));
}

function safeJson(raw: string): unknown {
	try {
		return JSON.parse(raw) as unknown;
	} catch {
		return null;
	}
}
