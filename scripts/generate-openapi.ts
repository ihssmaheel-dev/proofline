import fs from 'node:fs/promises';
import path from 'node:path';
import { buildOpenApiDocument } from '../src/lib/server/integrations/openapi';

async function main() {
	const outPath = path.resolve('docs/openapi.json');
	const doc = buildOpenApiDocument('https://your-proofline.example.invalid');
	await fs.mkdir(path.dirname(outPath), { recursive: true });
	await fs.writeFile(outPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
	console.log(`Wrote OpenAPI 3.1 contract to ${outPath}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
