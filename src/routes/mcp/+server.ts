import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { RequestEvent, RequestHandler } from './$types';
import { checkRateLimit } from '#lib/server/audit/rate-limit';
import { db } from '#lib/server/db';
import { createProoflineMcpServer } from '#lib/server/integrations/mcp-server';

function unauthorizedMcpResponse(origin: string, requestId: string): Response {
	const metadataUrl = `${origin}/.well-known/oauth-protected-resource/mcp`;
	return new Response(
		JSON.stringify({
			error: 'unauthorized',
			error_description: 'Valid OAuth 2.1 Bearer access token required for Proofline MCP.',
			requestId
		}),
		{
			status: 401,
			headers: {
				'content-type': 'application/json',
				'www-authenticate': `Bearer resource_metadata="${metadataUrl}", scope="overview:read jobs:read applications:read tasks:read"`
			}
		}
	);
}

async function handleMcpRequest(event: RequestEvent): Promise<Response> {
	const actor = event.locals.actor;
	if (!actor || actor.actorType === 'owner') {
		// Remote MCP requires OAuth 2.1 Bearer token (not browser session cookies)
		return unauthorizedMcpResponse(event.url.origin, event.locals.requestId);
	}

	const rate = await checkRateLimit(db, `mcp:${actor.actorId}`, 120, 60);
	if (!rate.allowed) {
		return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
			status: 429,
			headers: { 'content-type': 'application/json' }
		});
	}

	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	const mcpServer = createProoflineMcpServer(db, actor, event.locals.requestId);
	await mcpServer.connect(transport);

	return transport.handleRequest(event.request, {
		authInfo: {
			token: 'verified-oauth-jwt',
			clientId: actor.actorId,
			scopes: actor.scopes
		}
	});
}

export const GET: RequestHandler = (event) => handleMcpRequest(event);
export const POST: RequestHandler = (event) => handleMcpRequest(event);
export const DELETE: RequestHandler = (event) => handleMcpRequest(event);
