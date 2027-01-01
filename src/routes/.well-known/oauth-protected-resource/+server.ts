import { json } from '@sveltejs/kit';
import { MCP_OAUTH_ISSUER, MCP_RESOURCE_URL } from '$app/env/private';
import { buildProtectedResourceMetadata } from '#lib/server/integrations/mcp-server';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	return json(
		buildProtectedResourceMetadata(url.origin, {
			resourceUrl: MCP_RESOURCE_URL,
			issuer: MCP_OAUTH_ISSUER
		}),
		{
			headers: {
				'cache-control': 'public, max-age=300',
				'access-control-allow-origin': '*'
			}
		}
	);
};
