import { and, asc, desc, eq, like } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { companies, contacts, jobs, type ActorType } from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { DomainError } from './errors';

export function normalizeCompanyName(name: string): string {
	return name
		.toLowerCase()
		.replace(/\b(inc|llc|ltd|limited|gmbh|pte|corp|corporation|technologies|tech)\b\.?/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim()
		.replace(/\s+/g, '-');
}

export async function findOrCreateCompany(
	db: DbClient,
	userId: string,
	input: {
		name: string;
		country?: string | null;
		city?: string | null;
		industry?: string | null;
		careersUrl?: string | null;
		websiteUrl?: string | null;
		source?: string;
	}
) {
	const cleanName = input.name.trim();
	const normalizedName = normalizeCompanyName(cleanName) || cleanName.toLowerCase();

	const existing = await db
		.select()
		.from(companies)
		.where(and(eq(companies.userId, userId), eq(companies.normalizedName, normalizedName)))
		.limit(1);

	if (existing[0]) {
		return existing[0];
	}

	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	await db.insert(companies).values({
		id,
		userId,
		name: cleanName,
		normalizedName,
		country: input.country ?? null,
		city: input.city ?? null,
		industry: input.industry ?? null,
		careersUrl: input.careersUrl ?? null,
		websiteUrl: input.websiteUrl ?? null,
		source: input.source ?? 'manual',
		createdAt: now,
		updatedAt: now
	});

	const created = await db.select().from(companies).where(eq(companies.id, id)).limit(1);
	return created[0];
}

export async function listCompanies(
	db: DbClient,
	userId: string,
	filters: { q?: string; status?: string; limit?: number; offset?: number } = {}
) {
	const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
	const offset = Math.max(0, filters.offset ?? 0);
	const conditions = [eq(companies.userId, userId)];

	if (filters.status) conditions.push(eq(companies.researchStatus, filters.status));
	if (filters.q) conditions.push(like(companies.name, `%${filters.q.trim()}%`));

	const rows = await db
		.select()
		.from(companies)
		.where(and(...conditions))
		.orderBy(asc(companies.name))
		.limit(limit)
		.offset(offset);

	return rows;
}

export async function upsertCompany(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		id?: string;
		name: string;
		country?: string | null;
		city?: string | null;
		industry?: string | null;
		careersUrl?: string | null;
		websiteUrl?: string | null;
		researchStatus?: string;
		interestLevel?: string;
		sponsorTrackRecord?: string;
		source?: string;
		notes?: string | null;
		expectedVersion?: number;
	}
) {
	const now = new Date().toISOString();
	const normalizedName = normalizeCompanyName(input.name) || input.name.trim().toLowerCase();

	const existing = input.id
		? await db
				.select()
				.from(companies)
				.where(and(eq(companies.id, input.id), eq(companies.userId, actor.userId)))
				.limit(1)
		: await db
				.select()
				.from(companies)
				.where(
					and(eq(companies.userId, actor.userId), eq(companies.normalizedName, normalizedName))
				)
				.limit(1);

	const row = existing[0];
	if (row) {
		if (input.expectedVersion !== undefined && input.expectedVersion !== row.version) {
			throw new DomainError(
				'CONFLICT',
				`Company version mismatch: expected ${input.expectedVersion}, actual ${row.version}`
			);
		}
		const updatedValues = {
			name: input.name.trim(),
			country: input.country !== undefined ? input.country : row.country,
			city: input.city !== undefined ? input.city : row.city,
			industry: input.industry !== undefined ? input.industry : row.industry,
			careersUrl: input.careersUrl !== undefined ? input.careersUrl : row.careersUrl,
			websiteUrl: input.websiteUrl !== undefined ? input.websiteUrl : row.websiteUrl,
			researchStatus: input.researchStatus ?? row.researchStatus,
			interestLevel: input.interestLevel ?? row.interestLevel,
			sponsorTrackRecord: input.sponsorTrackRecord ?? row.sponsorTrackRecord,
			notes: actor.actorType === 'owner' && input.notes !== undefined ? input.notes : row.notes,
			version: row.version + 1,
			updatedAt: now
		};

		await db
			.update(companies)
			.set(updatedValues)
			.where(and(eq(companies.id, row.id), eq(companies.userId, actor.userId)));

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'company.update',
			entityType: 'company',
			entityId: row.id,
			requestId: actor.requestId,
			changedFields: Object.keys(updatedValues),
			before: { version: row.version, researchStatus: row.researchStatus },
			after: { version: updatedValues.version, researchStatus: updatedValues.researchStatus }
		});

		const refreshed = await db.select().from(companies).where(eq(companies.id, row.id)).limit(1);
		return { company: refreshed[0], created: false };
	}

	const id = crypto.randomUUID();
	await db.insert(companies).values({
		id,
		userId: actor.userId,
		name: input.name.trim(),
		normalizedName,
		country: input.country ?? null,
		city: input.city ?? null,
		industry: input.industry ?? null,
		careersUrl: input.careersUrl ?? null,
		websiteUrl: input.websiteUrl ?? null,
		researchStatus: input.researchStatus ?? 'discovered',
		interestLevel: input.interestLevel ?? 'medium',
		sponsorTrackRecord: input.sponsorTrackRecord ?? 'unknown',
		source: input.source ?? 'manual',
		notes: input.notes ?? null,
		createdAt: now,
		updatedAt: now
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'company.create',
		entityType: 'company',
		entityId: id,
		requestId: actor.requestId,
		after: { name: input.name.trim(), researchStatus: input.researchStatus ?? 'discovered' }
	});

	const created = await db.select().from(companies).where(eq(companies.id, id)).limit(1);
	return { company: created[0], created: true };
}

export async function getCompanyWithRelations(db: DbClient, userId: string, companyId: string) {
	const rows = await db
		.select()
		.from(companies)
		.where(and(eq(companies.id, companyId), eq(companies.userId, userId)))
		.limit(1);
	const company = rows[0];
	if (!company) return null;

	const [companyJobs, companyContacts] = await Promise.all([
		db
			.select()
			.from(jobs)
			.where(and(eq(jobs.userId, userId), eq(jobs.companyId, companyId)))
			.orderBy(desc(jobs.priorityScore)),
		db
			.select()
			.from(contacts)
			.where(and(eq(contacts.userId, userId), eq(contacts.companyId, companyId)))
			.orderBy(asc(contacts.name))
	]);

	return { company, jobs: companyJobs, contacts: companyContacts };
}
