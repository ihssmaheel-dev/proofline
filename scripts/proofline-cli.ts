import fs from 'node:fs/promises';
import path from 'node:path';

function getConfig() {
	const baseUrl = (
		process.env.PROOFLINE_URL ||
		process.env.CAREER_STUDIO_URL ||
		'http://127.0.0.1:5173'
	).replace(/\/$/, '');
	const token = process.env.PROOFLINE_TOKEN || process.env.CAREER_STUDIO_TOKEN || '';
	return { baseUrl, token };
}

async function apiRequest(
	route: string,
	options: { method?: string; body?: unknown; requireToken?: boolean } = {}
): Promise<unknown> {
	const { baseUrl, token } = getConfig();
	if (options.requireToken !== false && !token) {
		throw new Error('PROOFLINE_TOKEN is required (create a scoped token in Settings).');
	}
	const method = options.method ?? 'GET';
	const headers = new Headers();
	if (token) headers.set('authorization', `Bearer ${token}`);
	if (options.body !== undefined) {
		headers.set('content-type', 'application/json');
	}
	if (method !== 'GET' && method !== 'HEAD') {
		headers.set('idempotency-key', crypto.randomUUID());
	}

	const res = await fetch(`${baseUrl}/api/v1${route}`, {
		method,
		headers,
		body: options.body !== undefined ? JSON.stringify(options.body) : undefined
	});

	const contentType = res.headers.get('content-type') || '';
	const payload: unknown = contentType.includes('application/json')
		? ((await res.json()) as unknown)
		: await res.text();
	if (!res.ok) {
		const message = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
		throw new Error(`HTTP ${res.status} on ${method} ${route}: ${message}`);
	}
	return payload;
}

async function main() {
	const [cmd, ...rest] = process.argv.slice(2);
	if (!cmd || cmd === '--help' || cmd === '-h') {
		console.log(
			[
				'Proofline CLI (REST client)',
				'Env: PROOFLINE_URL (default http://127.0.0.1:5173), PROOFLINE_TOKEN',
				'',
				'Commands:',
				'  health                          Check API health endpoint',
				'  me                              Show current credential identity and scopes',
				'  overview                        Fetch Today overview JSON',
				'  jobs:list [stage]               List jobs (default stage=ready)',
				'  jobs:preview <items.json>       Dry-run preview a job upsert batch',
				'  jobs:commit <previewId> <hash>  Commit a staged job upsert batch',
				'  apps:list [status]              List applications (default status=active)',
				'  export [json|csv] [entity]      Export backup JSON or CSV (jobs/applications/contacts/companies)'
			].join('\n')
		);
		return;
	}

	if (cmd === 'health') {
		console.log(JSON.stringify(await apiRequest('/health', { requireToken: false }), null, 2));
		return;
	}
	if (cmd === 'me') {
		console.log(JSON.stringify(await apiRequest('/me'), null, 2));
		return;
	}
	if (cmd === 'overview') {
		console.log(JSON.stringify(await apiRequest('/overview'), null, 2));
		return;
	}
	if (cmd === 'jobs:list') {
		const stage = rest[0] || 'ready';
		console.log(
			JSON.stringify(await apiRequest(`/jobs?stage=${encodeURIComponent(stage)}`), null, 2)
		);
		return;
	}
	if (cmd === 'jobs:preview') {
		const file = rest[0];
		if (!file) throw new Error('Usage: jobs:preview <items.json>');
		const raw = JSON.parse(await fs.readFile(path.resolve(file), 'utf8')) as unknown;
		const body = Array.isArray(raw) ? { items: raw } : raw;
		console.log(
			JSON.stringify(
				await apiRequest('/jobs/upsert-batch/preview', { method: 'POST', body }),
				null,
				2
			)
		);
		return;
	}
	if (cmd === 'jobs:commit') {
		const [previewId, checksum] = rest;
		if (!previewId || !checksum) throw new Error('Usage: jobs:commit <previewId> <checksum>');
		console.log(
			JSON.stringify(
				await apiRequest('/jobs/upsert-batch/commit', {
					method: 'POST',
					body: { previewId, checksum }
				}),
				null,
				2
			)
		);
		return;
	}
	if (cmd === 'apps:list') {
		const status = rest[0] || 'active';
		console.log(
			JSON.stringify(
				await apiRequest(`/applications?status=${encodeURIComponent(status)}`),
				null,
				2
			)
		);
		return;
	}
	if (cmd === 'export') {
		const format = rest[0] || 'json';
		const entity = rest[1] || 'applications';
		const out = await apiRequest(
			`/export?format=${encodeURIComponent(format)}&entity=${encodeURIComponent(entity)}`
		);
		console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
		return;
	}

	throw new Error(`Unknown command "${cmd}". Run with --help for usage.`);
}

main().catch((err) => {
	console.error(err instanceof Error ? err.message : err);
	process.exit(1);
});
