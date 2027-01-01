import readXlsxFile from 'read-excel-file/node';
import { parseCsvMatrix } from './csv';

export interface ParsedWorkbookSheets {
	format: 'xlsx' | 'csv' | 'json';
	sheets: Record<string, unknown[][]>;
}

const MAX_IMPORT_BYTES = 15 * 1024 * 1024; // 15 MiB

export async function parseImportBuffer(
	buffer: Buffer,
	fileName: string,
	sheetHint?: string
): Promise<ParsedWorkbookSheets> {
	if (buffer.byteLength > MAX_IMPORT_BYTES) {
		throw new Error('Import file exceeds 15 MiB limit.');
	}

	const lower = fileName.toLowerCase();
	if (lower.endsWith('.json')) {
		const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
			throw new Error('JSON workbook must be an object mapping sheet names to 2D cell arrays.');
		}
		const sheets: Record<string, unknown[][]> = {};
		for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
			if (Array.isArray(v)) {
				sheets[k] = v.map((row): unknown[] => (Array.isArray(row) ? (row as unknown[]) : []));
			}
		}
		return { format: 'json', sheets };
	}

	if (lower.endsWith('.csv')) {
		const matrix = parseCsvMatrix(buffer.toString('utf8'));
		const tabName = sheetHint?.trim() || fileName.replace(/\.csv$/i, '');
		return { format: 'csv', sheets: { [tabName]: matrix } };
	}

	if (lower.endsWith('.xlsx')) {
		const parsedSheets = await readXlsxFile(buffer);
		const sheets: Record<string, unknown[][]> = {};
		for (const entry of parsedSheets) {
			sheets[entry.sheet] = entry.data;
		}
		return { format: 'xlsx', sheets };
	}

	throw new Error('Unsupported import format. Accepted: .xlsx, .csv, or .json');
}
