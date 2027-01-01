import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.actor?.actorType === 'owner') {
		redirect(303, '/today');
	}
	redirect(303, '/login');
};
