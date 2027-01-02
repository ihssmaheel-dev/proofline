import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db';
import { getResume } from '#lib/server/domain/resumes';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const actor = locals.actor!;
	const resume = await getResume(db, actor.userId, params.id);
	if (!resume) error(404, 'Resume not found');
	return { resume };
};
