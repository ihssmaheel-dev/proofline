import { db } from '#lib/server/db';
import { listResumeCompanies, listResumesForLibrary } from '#lib/server/domain/resumes';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const actor = locals.actor!;
	const q = url.searchParams.get('q')?.trim() ?? '';
	const company = url.searchParams.get('company') ?? 'all';
	const sort = url.searchParams.get('sort') === 'alpha' ? 'alpha' : 'recent';
	const page = Math.max(1, Number(url.searchParams.get('page') ?? '1') || 1);

	const [listing, companies] = await Promise.all([
		listResumesForLibrary(db, actor.userId, {
			q: q || undefined,
			company,
			sort,
			page,
			limit: 12
		}),
		listResumeCompanies(db, actor.userId)
	]);

	return {
		resumes: listing.resumes,
		total: listing.total,
		page: listing.page,
		companies,
		filters: { q, company, sort }
	};
};
