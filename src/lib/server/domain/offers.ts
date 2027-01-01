import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '../db/client';
import { applicationEvents, applications, offers, tasks, type ActorType } from '../db/schema';
import { writeAuditLog } from '../audit/audit';
import { DomainError } from './errors';

import { computeOfferCashTotal } from '#lib/utils/offers';

export { computeOfferCashTotal };

export async function createOffer(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	applicationId: string,
	input: {
		offerDate: string;
		decisionDeadline?: string | null;
		currency: string;
		annualBase?: number | null;
		annualBonus?: number | null;
		otherCash?: number | null;
		equityText?: string | null;
		benefitsText?: string | null;
		relocationSupport?: string | null;
		visaSupport?: string | null;
		status?: 'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
		notes?: string | null;
	}
) {
	const app = (
		await db
			.select()
			.from(applications)
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!app) throw new DomainError('NOT_FOUND', 'Application not found.');

	const offerId = crypto.randomUUID();
	const nowIso = new Date().toISOString();
	const offerStatus = input.status ?? 'pending';

	await db.transaction(async (tx) => {
		await tx.insert(offers).values({
			id: offerId,
			userId: actor.userId,
			applicationId,
			offerDate: input.offerDate,
			decisionDeadline: input.decisionDeadline ?? null,
			currency: input.currency.toUpperCase(),
			annualBase: input.annualBase ?? null,
			annualBonus: input.annualBonus ?? null,
			otherCash: input.otherCash ?? null,
			equityText: input.equityText ?? null,
			benefitsText: input.benefitsText ?? null,
			relocationSupport: input.relocationSupport ?? null,
			visaSupport: input.visaSupport ?? null,
			status: offerStatus,
			notes: input.notes ?? null,
			createdAt: nowIso,
			updatedAt: nowIso
		});

		const nextAppStatus = offerStatus === 'accepted' ? 'accepted' : 'offer';
		await tx
			.update(applications)
			.set({
				status: nextAppStatus,
				firstResponseAt: app.firstResponseAt ?? nowIso,
				lastContactAt: nowIso,
				version: app.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(applications.id, applicationId), eq(applications.userId, actor.userId)));

		await tx.insert(applicationEvents).values({
			userId: actor.userId,
			applicationId,
			eventType: 'offer_received',
			happenedAt: `${input.offerDate}T00:00:00.000Z`,
			sourceType: 'manual',
			actor: actor.actorType,
			priorStatus: app.status,
			newStatus: nextAppStatus,
			note: `Recorded ${input.currency.toUpperCase()} offer (${input.offerDate}).`,
			createdAt: nowIso
		});

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'offer.create',
			entityType: 'offer',
			entityId: offerId,
			requestId: actor.requestId,
			after: { applicationId, currency: input.currency, status: offerStatus }
		});
	});

	const created = await db.select().from(offers).where(eq(offers.id, offerId)).limit(1);
	return created[0];
}

export async function updateOffer(
	db: DbClient,
	actor: { userId: string; actorType: ActorType; actorId: string; requestId: string },
	offerId: string,
	patch: Record<string, unknown> & { expectedVersion?: number }
) {
	const existing = (
		await db
			.select()
			.from(offers)
			.where(and(eq(offers.id, offerId), eq(offers.userId, actor.userId)))
			.limit(1)
	)[0];
	if (!existing) throw new DomainError('NOT_FOUND', 'Offer not found.');
	if (patch.expectedVersion !== undefined && patch.expectedVersion !== existing.version) {
		throw new DomainError('CONFLICT', 'Offer version conflict.');
	}

	const nowIso = new Date().toISOString();
	const nextOfferStatus = (patch.status as string | undefined) ?? existing.status;

	await db.transaction(async (tx) => {
		await tx
			.update(offers)
			.set({
				status: nextOfferStatus,
				decisionDeadline:
					patch.decisionDeadline !== undefined
						? (patch.decisionDeadline as string | null)
						: existing.decisionDeadline,
				annualBase:
					patch.annualBase !== undefined
						? (patch.annualBase as number | null)
						: existing.annualBase,
				annualBonus:
					patch.annualBonus !== undefined
						? (patch.annualBonus as number | null)
						: existing.annualBonus,
				otherCash:
					patch.otherCash !== undefined ? (patch.otherCash as number | null) : existing.otherCash,
				equityText:
					patch.equityText !== undefined
						? (patch.equityText as string | null)
						: existing.equityText,
				benefitsText:
					patch.benefitsText !== undefined
						? (patch.benefitsText as string | null)
						: existing.benefitsText,
				relocationSupport:
					patch.relocationSupport !== undefined
						? (patch.relocationSupport as string | null)
						: existing.relocationSupport,
				visaSupport:
					patch.visaSupport !== undefined
						? (patch.visaSupport as string | null)
						: existing.visaSupport,
				notes: patch.notes !== undefined ? (patch.notes as string | null) : existing.notes,
				version: existing.version + 1,
				updatedAt: nowIso
			})
			.where(and(eq(offers.id, offerId), eq(offers.userId, actor.userId)));

		if (nextOfferStatus === 'accepted' && existing.status !== 'accepted') {
			const parentApp = (
				await tx
					.select()
					.from(applications)
					.where(
						and(eq(applications.id, existing.applicationId), eq(applications.userId, actor.userId))
					)
					.limit(1)
			)[0];

			if (parentApp && parentApp.status !== 'accepted') {
				await tx
					.update(applications)
					.set({
						status: 'accepted',
						lastContactAt: nowIso,
						version: parentApp.version + 1,
						updatedAt: nowIso
					})
					.where(and(eq(applications.id, parentApp.id), eq(applications.userId, actor.userId)));

				await tx.insert(applicationEvents).values({
					userId: actor.userId,
					applicationId: parentApp.id,
					eventType: 'status_accepted',
					happenedAt: nowIso,
					sourceType: 'manual',
					actor: actor.actorType,
					priorStatus: parentApp.status,
					newStatus: 'accepted',
					note: `Offer ${offerId} accepted.`,
					createdAt: nowIso
				});

				await tx
					.update(tasks)
					.set({
						status: 'dismissed',
						version: sql`${tasks.version} + 1`,
						updatedAt: nowIso
					})
					.where(
						and(
							eq(tasks.userId, actor.userId),
							eq(tasks.linkedEntityType, 'application'),
							eq(tasks.linkedEntityId, parentApp.id),
							eq(tasks.kind, 'follow_up'),
							inArray(tasks.status, ['open', 'snoozed'])
						)
					);
			}
		}

		await writeAuditLog(tx as unknown as DbClient, {
			userId: actor.userId,
			actorType: actor.actorType,
			actorId: actor.actorId,
			action: 'offer.update',
			entityType: 'offer',
			entityId: offerId,
			requestId: actor.requestId,
			before: { status: existing.status, version: existing.version },
			after: {
				status: nextOfferStatus,
				version: existing.version + 1
			}
		});
	});

	const updated = await db.select().from(offers).where(eq(offers.id, offerId)).limit(1);
	return updated[0];
}
