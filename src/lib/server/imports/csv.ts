import { escapeSpreadsheetFormulaCell } from '#lib/utils/url';

/**
 * RFC 4180 compliant CSV parser that safely preserves raw cell strings without
 * evaluating spreadsheet formulas.
 */
export function parseCsvMatrix(rawText: string): string[][] {
	const text = rawText.replace(/^\uFEFF/, ''); // strip UTF-8 BOM
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentCell = '';
	let inQuotes = false;

	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		const next = text[i + 1];

		if (inQuotes) {
			if (ch === '"' && next === '"') {
				currentCell += '"';
				i += 1;
			} else if (ch === '"') {
				inQuotes = false;
			} else {
				currentCell += ch;
			}
			continue;
		}

		if (ch === '"') {
			inQuotes = true;
		} else if (ch === ',') {
			currentRow.push(currentCell);
			currentCell = '';
		} else if (ch === '\r' && next === '\n') {
			currentRow.push(currentCell);
			rows.push(currentRow);
			currentRow = [];
			currentCell = '';
			i += 1;
		} else if (ch === '\n' || ch === '\r') {
			currentRow.push(currentCell);
			rows.push(currentRow);
			currentRow = [];
			currentCell = '';
		} else {
			currentCell += ch;
		}
	}

	if (currentCell.length > 0 || currentRow.length > 0) {
		currentRow.push(currentCell);
		rows.push(currentRow);
	}

	return rows;
}

export function serializeCsv(headers: string[], rows: Array<Array<unknown>>): string {
	const encodeCell = (val: unknown): string => {
		const safe = escapeSpreadsheetFormulaCell(val);
		if (/[",\r\n]/.test(safe)) {
			return `"${safe.replace(/"/g, '""')}"`;
		}
		return safe;
	};

	const lines = [headers.map(encodeCell).join(',')];
	for (const row of rows) {
		lines.push(row.map(encodeCell).join(','));
	}
	return lines.join('\r\n');
}
