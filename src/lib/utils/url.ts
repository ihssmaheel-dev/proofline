/**
 * Validates that an external link uses an explicit http or https scheme
 * and rejects javascript:, data:, file:, or malformed URLs.
 */
export function isSafeHttpUrl(raw: string | null | undefined): boolean {
	if (!raw) return false;
	const trimmed = raw.trim();
	if (!trimmed) return false;
	try {
		const parsed = new URL(trimmed);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:';
	} catch {
		return false;
	}
}

export function safeExternalHref(raw: string | null | undefined): string | null {
	if (!isSafeHttpUrl(raw)) return null;
	return new URL(raw!.trim()).toString();
}

/**
 * Canonicalizes a job or company URL for deduplication while preserving essential
 * query parameters like Indeed `jk`, Greenhouse `gh_jid`, Lever/Workable/ATS IDs.
 */
export function canonicalizeJobUrl(raw: string | null | undefined): string | null {
	if (!isSafeHttpUrl(raw)) return null;
	const url = new URL(raw!.trim());
	url.hash = '';
	url.hostname = url.hostname.toLowerCase();

	const trackingParams = new Set([
		'utm_source',
		'utm_medium',
		'utm_campaign',
		'utm_term',
		'utm_content',
		'ref',
		'referer',
		'fbclid',
		'gclid',
		'mc_cid',
		'mc_eid',
		'trk',
		'trackingid',
		'currentjobid'
	]);

	const keptParams = new URLSearchParams();
	const sortedEntries = [...url.searchParams.entries()].sort(([a], [b]) => a.localeCompare(b));
	for (const [key, value] of sortedEntries) {
		if (!trackingParams.has(key.toLowerCase()) && value !== '') {
			keptParams.append(key, value);
		}
	}

	url.search = keptParams.toString() ? `?${keptParams.toString()}` : '';
	if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
		url.pathname = url.pathname.slice(0, -1);
	}
	return url.toString();
}

/**
 * Escapes leading spreadsheet formula triggers before writing CSV cells.
 */
export function escapeSpreadsheetFormulaCell(value: unknown): string {
	if (value === null || value === undefined) return '';
	let str =
		typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
			? String(value)
			: JSON.stringify(value);
	if (/^[=+\-@\t\r]/.test(str)) {
		str = `'${str}`;
	}
	return str;
}
