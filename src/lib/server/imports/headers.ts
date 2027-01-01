import { convertSpreadsheetSerialDate, isValidIsoDate } from '../domain/dates';

export const DERIVED_SHEETS_TO_SKIP = new Set([
	'dashboard',
	'smart calendar',
	'action centre',
	'action center',
	'analytics data'
]);

export function cellToText(raw: unknown): string {
	if (raw === null || raw === undefined) return '';
	if (typeof raw === 'string') return raw;
	if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
	if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? '' : raw.toISOString();
	return JSON.stringify(raw);
}

export function normalizeHeaderName(raw: unknown): string {
	return cellToText(raw).trim().toLowerCase().replace(/\s+/g, ' ');
}

export function detectHeaderRowIndex(
	matrix: unknown[][],
	sheetName: string,
	expectedMarkers: string[]
): number {
	const lowerSheet = sheetName.trim().toLowerCase();
	const defaultIndex = lowerSheet.includes('sync log') ? 3 : 5;

	for (let r = 0; r < Math.min(12, matrix.length); r += 1) {
		const row = matrix[r] ?? [];
		const normalizedCells = new Set(row.map(normalizeHeaderName).filter(Boolean));
		let hits = 0;
		for (const marker of expectedMarkers) {
			if (normalizedCells.has(marker.toLowerCase())) hits += 1;
		}
		if (hits >= 2) return r;
	}

	if (matrix[defaultIndex]?.some((c) => cellToText(c).trim() !== '')) {
		return defaultIndex;
	}

	for (let r = 0; r < matrix.length; r += 1) {
		if ((matrix[r] ?? []).some((c) => cellToText(c).trim() !== '')) {
			return r;
		}
	}
	return 0;
}

export function parseSheetObjects(
	matrix: unknown[][],
	sheetName: string,
	expectedMarkers: string[]
): {
	headerRowNumber: number;
	headers: string[];
	records: Array<{
		rowNumber: number;
		fields: Record<string, unknown>;
		formulasDetected: string[];
	}>;
} {
	if (matrix.length === 0) {
		return { headerRowNumber: 1, headers: [], records: [] };
	}

	const headerIdx = detectHeaderRowIndex(matrix, sheetName, expectedMarkers);
	const rawHeaders = matrix[headerIdx] ?? [];
	const headers = rawHeaders.map((h) => cellToText(h).trim());
	const records: Array<{
		rowNumber: number;
		fields: Record<string, unknown>;
		formulasDetected: string[];
	}> = [];

	for (let r = headerIdx + 1; r < matrix.length; r += 1) {
		const row = matrix[r] ?? [];
		const hasAnyValue = row.some((cell) => cellToText(cell).trim() !== '');
		if (!hasAnyValue) continue;

		const fields: Record<string, unknown> = {};
		const formulasDetected: string[] = [];

		for (let c = 0; c < headers.length; c += 1) {
			const header = headers[c];
			if (!header) continue;
			const val = row[c] ?? null;
			if (typeof val === 'string' && val.trim().startsWith('=')) {
				formulasDetected.push(header);
			}
			fields[header] = val;
		}

		records.push({
			rowNumber: r + 1,
			fields,
			formulasDetected
		});
	}

	return {
		headerRowNumber: headerIdx + 1,
		headers: headers.filter(Boolean),
		records
	};
}

export function pickField(fields: Record<string, unknown>, aliases: string[]): unknown {
	const map = new Map<string, unknown>();
	for (const [k, v] of Object.entries(fields)) {
		map.set(normalizeHeaderName(k), v);
	}
	for (const alias of aliases) {
		const hit = map.get(normalizeHeaderName(alias));
		if (hit !== undefined && hit !== null && cellToText(hit).trim() !== '') {
			return hit;
		}
	}
	return null;
}

/** Return the trimmed text representation of the first matching field alias, or fallback. */
export function pickText(
	fields: Record<string, unknown>,
	aliases: string[],
	fallback = ''
): string {
	const hit = pickField(fields, aliases);
	if (hit === null || hit === undefined) return fallback;
	const text = cellToText(hit).trim();
	return text || fallback;
}

/** Return the trimmed text representation of the first matching field alias, or null when empty. */
export function pickOptionalText(
	fields: Record<string, unknown>,
	aliases: string[]
): string | null {
	const text = pickText(fields, aliases, '');
	return text || null;
}

export function parseSpreadsheetDateField(raw: unknown): {
	isoDate: string | null;
	isoTimestamp: string | null;
	warning?: string;
} {
	if (raw === null || raw === undefined) return { isoDate: null, isoTimestamp: null };
	if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
		return { isoDate: raw.toISOString().slice(0, 10), isoTimestamp: raw.toISOString() };
	}
	if (typeof raw === 'number' && Number.isFinite(raw)) {
		try {
			const conv = convertSpreadsheetSerialDate(raw);
			return { isoDate: conv.isoDate, isoTimestamp: conv.isoTimestamp };
		} catch {
			return { isoDate: null, isoTimestamp: null, warning: `Unparsable serial date: ${raw}` };
		}
	}
	const str = cellToText(raw).trim();
	if (!str || str === '-' || str.toLowerCase() === 'unknown' || str.toLowerCase() === 'n/a') {
		return { isoDate: null, isoTimestamp: null };
	}
	if (/^\d{5}(\.\d+)?$/.test(str)) {
		try {
			const conv = convertSpreadsheetSerialDate(Number(str));
			return { isoDate: conv.isoDate, isoTimestamp: conv.isoTimestamp };
		} catch {
			return { isoDate: null, isoTimestamp: null, warning: `Unparsable serial date: ${str}` };
		}
	}
	if (isValidIsoDate(str.slice(0, 10))) {
		const parsedDt = new Date(str);
		return {
			isoDate: str.slice(0, 10),
			isoTimestamp: !Number.isNaN(parsedDt.getTime())
				? parsedDt.toISOString()
				: `${str.slice(0, 10)}T00:00:00.000Z`
		};
	}
	const parsed = new Date(str);
	if (!Number.isNaN(parsed.getTime())) {
		return {
			isoDate: parsed.toISOString().slice(0, 10),
			isoTimestamp: parsed.toISOString()
		};
	}
	return { isoDate: null, isoTimestamp: null, warning: `Unparsable date value: ${str}` };
}

export function parseNullableInteger(raw: unknown): number | null {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
	const cleaned = cellToText(raw)
		.replace(/[,$\s]/g, '')
		.trim();
	if (!cleaned) return null;
	const n = Number(cleaned);
	return Number.isFinite(n) ? Math.round(n) : null;
}
