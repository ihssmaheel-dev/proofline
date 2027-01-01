import { fail } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { listCompanies, upsertCompany } from '#lib/server/domain/companies';
import {
	createContactInteraction,
	listAgencyReferences,
	listContacts,
	updateContactInteractionStatus,
	upsertContact
} from '#lib/server/domain/contacts';
import { DomainError } from '#lib/server/domain/errors';
import { numField, optStrField, strField } from '#lib/utils/form';
import { companyUpsertSchema, contactUpsertSchema } from '#lib/validation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const q = url.searchParams.get('q') ?? '';
	const tabParam = url.searchParams.get('tab') ?? 'contacts';
	const tab = tabParam === 'companies' || tabParam === 'agencies' ? tabParam : 'contacts';
	const verifiedOnly = url.searchParams.get('verified') === '1';

	const [contactsList, companiesList, agenciesList] = await Promise.all([
		listContacts(db, actor.userId, { q, verifiedOnly }),
		listCompanies(db, actor.userId, { q }),
		listAgencyReferences(db, actor.userId)
	]);

	return {
		contacts: contactsList,
		companies: companiesList,
		agencies: agenciesList,
		filters: { q, tab, verifiedOnly }
	};
};

export const actions: Actions = {
	upsertContact: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = contactUpsertSchema.safeParse({
			id: optStrField(fd, 'id') ?? undefined,
			companyName: optStrField(fd, 'companyName'),
			name: strField(fd, 'name'),
			roleTitle: optStrField(fd, 'roleTitle'),
			contextText: optStrField(fd, 'contextText'),
			publicWorkEmail: optStrField(fd, 'publicWorkEmail'),
			verifiedProfileUrl: optStrField(fd, 'verifiedProfileUrl'),
			sourceUrl: optStrField(fd, 'sourceUrl'),
			confidence: strField(fd, 'confidence') || 'unverified',
			isVerified: fd.get('isVerified') === 'true',
			notes: optStrField(fd, 'notes'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid contact input.' });
		}

		try {
			await upsertContact(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	upsertCompany: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();

		const parsed = companyUpsertSchema.safeParse({
			id: optStrField(fd, 'id') ?? undefined,
			name: strField(fd, 'name'),
			country: optStrField(fd, 'country'),
			city: optStrField(fd, 'city'),
			industry: optStrField(fd, 'industry'),
			careersUrl: optStrField(fd, 'careersUrl'),
			researchStatus: strField(fd, 'researchStatus') || 'discovered',
			interestLevel: strField(fd, 'interestLevel') || 'medium',
			sponsorTrackRecord: strField(fd, 'sponsorTrackRecord') || 'unknown',
			notes: optStrField(fd, 'notes'),
			expectedVersion: numField(fd, 'version') ?? undefined
		});
		if (!parsed.success) {
			return fail(422, { error: parsed.error.issues[0]?.message ?? 'Invalid company input.' });
		}

		try {
			await upsertCompany(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				parsed.data
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	draftFollowUp: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const contactId = strField(fd, 'contactId');
		const subjectSummary = optStrField(fd, 'subjectSummary');
		const draftText = optStrField(fd, 'draftText');
		if (!contactId || !draftText) {
			return fail(422, { error: 'Contact and draft text are required.' });
		}

		try {
			await createContactInteraction(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				{
					contactId,
					interactionType: 'draft_follow_up',
					channel: strField(fd, 'channel') || 'email',
					subjectSummary,
					draftText,
					status: 'draft'
				}
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	},

	updateInteractionStatus: async ({ request, locals }) => {
		const actor = locals.actor!;
		const fd = await request.formData();
		const interactionId = strField(fd, 'interactionId');
		const statusRaw = strField(fd, 'status');
		if (
			!interactionId ||
			(statusRaw !== 'draft' && statusRaw !== 'approved_by_owner' && statusRaw !== 'sent_manually')
		) {
			return fail(422, { error: 'Valid interaction ID and status are required.' });
		}

		try {
			await updateContactInteractionStatus(
				db,
				{
					userId: actor.userId,
					actorType: actor.actorType,
					actorId: actor.actorId,
					requestId: locals.requestId
				},
				interactionId,
				statusRaw
			);
			return { success: true };
		} catch (err) {
			if (err instanceof DomainError) return fail(err.status, { error: err.message });
			throw err;
		}
	}
};
