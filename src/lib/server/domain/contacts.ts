import { and, asc, desc, eq, isNull, or } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { containsLike } from '../db/like';
import {
	agencyReferences,
	companies,
	contactInteractions,
	contacts,
	type ActorType
} from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { findOrCreateCompany } from './companies';
import { DomainError } from './errors';

export async function listContacts(
	db: DbClient,
	userId: string,
	filters: { q?: string; verifiedOnly?: boolean; limit?: number } = {}
) {
	const limit = Math.min(200, Math.max(1, filters.limit ?? 100));
	const conditions = [eq(contacts.userId, userId)];
	if (filters.verifiedOnly) conditions.push(eq(contacts.isVerified, true));
	if (filters.q && filters.q.trim()) {
		conditions.push(
			or(
				containsLike(contacts.name, filters.q),
				containsLike(contacts.roleTitle, filters.q),
				containsLike(contacts.publicWorkEmail, filters.q),
				containsLike(companies.name, filters.q)
			)!
		);
	}

	const rows = await db
		.select({
			contact: contacts,
			companyName: companies.name,
			companyCountry: companies.country,
			companyCareersUrl: companies.careersUrl
		})
		.from(contacts)
		.leftJoin(companies, eq(contacts.companyId, companies.id))
		.where(and(...conditions))
		.orderBy(desc(contacts.isVerified), asc(contacts.name))
		.limit(limit);

	const interactions = await db
		.select()
		.from(contactInteractions)
		.where(eq(contactInteractions.userId, userId))
		.orderBy(desc(contactInteractions.happenedAt))
		.limit(200);

	const interactionsByContact = new Map<string, (typeof interactions)[number][]>();
	for (const item of interactions) {
		const bucket = interactionsByContact.get(item.contactId) ?? [];
		bucket.push(item);
		interactionsByContact.set(item.contactId, bucket);
	}

	return rows.map((r) => ({
		...r.contact,
		companyName: r.companyName,
		companyCountry: r.companyCountry,
		companyCareersUrl: r.companyCareersUrl,
		interactions: interactionsByContact.get(r.contact.id) ?? []
	}));
}

export async function upsertContact(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		id?: string;
		companyName?: string | null;
		name: string;
		roleTitle?: string | null;
		contextText?: string | null;
		publicWorkEmail?: string | null;
		verifiedProfileUrl?: string | null;
		sourceUrl?: string | null;
		confidence?: string;
		isVerified?: boolean;
		notes?: string | null;
		expectedVersion?: number;
	}
) {
	const nowIso = new Date().toISOString();
	let companyId: string | null = null;
	if (input.companyName?.trim()) {
		const company = await findOrCreateCompany(db, actor.userId, {
			name: input.companyName.trim(),
			source: 'contact_upsert'
		});
		companyId = company.id;
	}

	const existing = input.id
		? (
				await db
					.select()
					.from(contacts)
					.where(and(eq(contacts.id, input.id), eq(contacts.userId, actor.userId)))
					.limit(1)
			)[0]
		: (
				await db
					.select()
					.from(contacts)
					.where(
						and(
							eq(contacts.userId, actor.userId),
							eq(contacts.name, input.name.trim()),
							companyId ? eq(contacts.companyId, companyId) : isNull(contacts.companyId)
						)
					)
					.limit(1)
			)[0];

	if (existing) {
		if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
			throw new DomainError('CONFLICT', 'Contact version conflict.');
		}
		await db
			.update(contacts)
			.set({
				companyId: companyId ?? existing.companyId,
				roleTitle: input.roleTitle !== undefined ? input.roleTitle : existing.roleTitle,
				contextText: input.contextText !== undefined ? input.contextText : existing.contextText,
				publicWorkEmail:
					input.publicWorkEmail !== undefined ? input.publicWorkEmail : existing.publicWorkEmail,
				verifiedProfileUrl:
					input.verifiedProfileUrl !== undefined
						? input.verifiedProfileUrl
						: existing.verifiedProfileUrl,
				sourceUrl: input.sourceUrl !== undefined ? input.sourceUrl : existing.sourceUrl,
				confidence: input.confidence ?? existing.confidence,
				isVerified: input.isVerified ?? existing.isVerified,
				notes:
					actor.actorType === 'owner' && input.notes !== undefined ? input.notes : existing.notes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(contacts.id, existing.id), eq(contacts.userId, actor.userId)));

		await writeAuditLog(db, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'contact.update',
			entityType: 'contact',
			entityId: existing.id,
			requestId: actor.requestId,
			after: { name: existing.name, isVerified: input.isVerified ?? existing.isVerified }
		});

		const updated = (
			await db.select().from(contacts).where(eq(contacts.id, existing.id)).limit(1)
		)[0];
		return { contact: updated, created: false };
	}

	const contactId = crypto.randomUUID();
	await db.insert(contacts).values({
		id: contactId,
		userId: actor.userId,
		companyId,
		name: input.name.trim(),
		roleTitle: input.roleTitle ?? null,
		contextText: input.contextText ?? null,
		publicWorkEmail: input.publicWorkEmail ?? null,
		verifiedProfileUrl: input.verifiedProfileUrl ?? null,
		sourceUrl: input.sourceUrl ?? null,
		confidence: input.confidence ?? (input.isVerified ? 'verified_public' : 'unverified'),
		isVerified: Boolean(input.isVerified),
		notes: input.notes ?? null,
		createdAt: nowIso,
		updatedAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'contact.create',
		entityType: 'contact',
		entityId: contactId,
		requestId: actor.requestId,
		after: { name: input.name.trim(), isVerified: Boolean(input.isVerified) }
	});

	const created = (await db.select().from(contacts).where(eq(contacts.id, contactId)).limit(1))[0];
	return { contact: created, created: true };
}

export async function createContactInteraction(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	input: {
		contactId: string;
		applicationId?: string | null;
		jobId?: string | null;
		interactionType?: string;
		channel?: string;
		subjectSummary?: string | null;
		draftText?: string | null;
		status?: 'draft' | 'approved_by_owner' | 'sent_manually';
		notes?: string | null;
	}
) {
	const contact = (
		await db
			.select()
			.from(contacts)
			.where(and(eq(contacts.id, input.contactId), eq(contacts.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!contact) throw new DomainError('NOT_FOUND', 'Contact not found.');

	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	await db.insert(contactInteractions).values({
		id,
		userId: actor.userId,
		contactId: input.contactId,
		applicationId: input.applicationId ?? null,
		jobId: input.jobId ?? null,
		interactionType: input.interactionType ?? 'draft_follow_up',
		channel: input.channel ?? 'email',
		happenedAt: nowIso,
		subjectSummary: input.subjectSummary ?? null,
		draftText: input.draftText ?? null,
		status: input.status ?? 'draft',
		notes: input.notes ?? null,
		createdAt: nowIso
	});

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'contact.interaction_draft',
		entityType: 'contact_interaction',
		entityId: id,
		requestId: actor.requestId,
		after: { contactId: input.contactId, status: input.status ?? 'draft' }
	});

	const created = await db
		.select()
		.from(contactInteractions)
		.where(eq(contactInteractions.id, id))
		.limit(1);
	return created[0];
}

export async function updateContactInteractionStatus(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	interactionId: string,
	status: 'draft' | 'approved_by_owner' | 'sent_manually'
) {
	if (actor.actorType === 'tris' && status !== 'draft') {
		throw new DomainError(
			'FORBIDDEN',
			'Assistant integrations cannot approve or mark outreach drafts as sent.'
		);
	}

	const existing = (
		await db
			.select()
			.from(contactInteractions)
			.where(
				and(eq(contactInteractions.id, interactionId), eq(contactInteractions.userId, actor.userId))
			)
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Interaction draft not found.');

	await db
		.update(contactInteractions)
		.set({ status })
		.where(
			and(eq(contactInteractions.id, interactionId), eq(contactInteractions.userId, actor.userId))
		);

	await writeAuditLog(db, {
		userId: actor.userId,
		actorType: actor.actorType,
		actorId: actor.actorId,
		action: 'contact.interaction_status',
		entityType: 'contact_interaction',
		entityId: interactionId,
		requestId: actor.requestId,
		before: { status: existing.status },
		after: { status }
	});

	return (
		await db
			.select()
			.from(contactInteractions)
			.where(eq(contactInteractions.id, interactionId))
			.limit(1)
	)[0];
}

export async function listAgencyReferences(db: DbClient, userId: string) {
	return db
		.select()
		.from(agencyReferences)
		.where(eq(agencyReferences.userId, userId))
		.orderBy(asc(agencyReferences.verificationStatus), asc(agencyReferences.name));
}

export async function upsertAgencyReference(
	db: DbClient,
	userId: string,
	input: {
		name: string;
		region?: string;
		websiteUrl?: string | null;
		contactEmail?: string | null;
		verificationStatus?: 'verified' | 'unverified_screenshot' | 'stale';
		sourceNote?: string | null;
		notes?: string | null;
	}
) {
	const existing = (
		await db
			.select()
			.from(agencyReferences)
			.where(and(eq(agencyReferences.userId, userId), eq(agencyReferences.name, input.name.trim())))
			.limit(1)
	)[0];
	const nowIso = new Date().toISOString();

	if (existing) {
		await db
			.update(agencyReferences)
			.set({
				region: input.region ?? existing.region,
				websiteUrl: input.websiteUrl !== undefined ? input.websiteUrl : existing.websiteUrl,
				contactEmail: input.contactEmail !== undefined ? input.contactEmail : existing.contactEmail,
				verificationStatus: input.verificationStatus ?? existing.verificationStatus,
				sourceNote: input.sourceNote !== undefined ? input.sourceNote : existing.sourceNote,
				notes: input.notes !== undefined ? input.notes : existing.notes,
				updatedAt: nowIso
			})
			.where(and(eq(agencyReferences.id, existing.id), eq(agencyReferences.userId, userId)));
		return (
			await db.select().from(agencyReferences).where(eq(agencyReferences.id, existing.id)).limit(1)
		)[0];
	}

	const id = crypto.randomUUID();
	await db.insert(agencyReferences).values({
		id,
		userId,
		name: input.name.trim(),
		region: input.region ?? 'AE',
		websiteUrl: input.websiteUrl ?? null,
		contactEmail: input.contactEmail ?? null,
		verificationStatus: input.verificationStatus ?? 'unverified_screenshot',
		sourceNote: input.sourceNote ?? null,
		notes: input.notes ?? null,
		createdAt: nowIso,
		updatedAt: nowIso
	});
	return (await db.select().from(agencyReferences).where(eq(agencyReferences.id, id)).limit(1))[0];
}
