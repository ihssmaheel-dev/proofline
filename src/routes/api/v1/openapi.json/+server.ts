import { json } from '@sveltejs/kit';
import { buildOpenApiDocument } from '#lib/server/integrations/openapi';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	return json(buildOpenApiDocument(url.origin));
};
