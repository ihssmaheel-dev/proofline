/**
 * Timezone-safe date-only (YYYY-MM-DD) and timestamp utilities anchored by default
 * to Asia/Kolkata (or any configured IANA timezone).
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidIsoDate(value: string): boolean {
	if (!ISO_DATE_RE.test(value)) return false;
	const [year, month, day] = value.split('-').map(Number);
	const dt = new Date(Date.UTC(year, month - 1, day));
	return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function isValidTimeZone(timeZone: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
		return true;
	} catch {
		return false;
	}
}

/**
 * Formats an instant (Date or UTC ISO string) as YYYY-MM-DD in the given IANA timezone.
 */
export function formatDateInZone(
	instant: Date | string = new Date(),
	timeZone: string = DEFAULT_TIMEZONE
): string {
	const date = typeof instant === 'string' ? new Date(instant) : instant;
	if (Number.isNaN(date.getTime())) {
		throw new Error(`Invalid date instant: ${String(instant)}`);
	}
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date);

	const year = parts.find((p) => p.type === 'year')?.value;
	const month = parts.find((p) => p.type === 'month')?.value;
	const day = parts.find((p) => p.type === 'day')?.value;
	return `${year}-${month}-${day}`;
}

export function formatDateTimeInZone(
	instant: Date | string,
	timeZone: string = DEFAULT_TIMEZONE
): string {
	const date = typeof instant === 'string' ? new Date(instant) : instant;
	if (Number.isNaN(date.getTime())) return String(instant);
	return new Intl.DateTimeFormat('en-GB', {
		timeZone,
		year: 'numeric',
		month: 'short',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(date);
}

function getZonedWallClockMs(utcMs: number, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(new Date(utcMs));

	const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
	return Date.UTC(
		get('year'),
		get('month') - 1,
		get('day'),
		get('hour'),
		get('minute'),
		get('second')
	);
}

/**
 * Converts a local wall-clock date + time in an IANA timezone into a UTC ISO-8601 string.
 */
export function localDateTimeToUtcIso(
	isoDate: string,
	timeHm: string,
	timeZone: string = DEFAULT_TIMEZONE
): string {
	if (!isValidIsoDate(isoDate)) {
		throw new Error(`Invalid ISO date: ${isoDate}`);
	}
	if (!TIME_HM_RE.test(timeHm)) {
		throw new Error(`Invalid HH:MM time: ${timeHm}`);
	}
	if (!isValidTimeZone(timeZone)) {
		throw new Error(`Invalid IANA timezone: ${timeZone}`);
	}
	const [y, m, d] = isoDate.split('-').map(Number);
	const [hh, mm] = timeHm.split(':').map(Number);
	const targetWallMs = Date.UTC(y, m - 1, d, hh, mm, 0);

	// Two-pass fixed-point iteration resolves DST transitions accurately
	let candidateUtc = targetWallMs;
	for (let i = 0; i < 2; i += 1) {
		const renderedWall = getZonedWallClockMs(candidateUtc, timeZone);
		candidateUtc += targetWallMs - renderedWall;
	}
	return new Date(candidateUtc).toISOString();
}

/**
 * Adds whole calendar days to a YYYY-MM-DD date string without DST/local-offset drift.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
	if (!isValidIsoDate(isoDate)) {
		throw new Error(`Invalid ISO date: ${isoDate}`);
	}
	const [y, m, d] = isoDate.split('-').map(Number);
	const dt = new Date(Date.UTC(y, m - 1, d + days));
	return dt.toISOString().slice(0, 10);
}

export function diffDaysBetweenIsoDates(fromDate: string, toDate: string): number {
	if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate)) {
		throw new Error(`Invalid ISO date pair: ${fromDate}, ${toDate}`);
	}
	const [y1, m1, d1] = fromDate.split('-').map(Number);
	const [y2, m2, d2] = toDate.split('-').map(Number);
	const ms1 = Date.UTC(y1, m1 - 1, d1);
	const ms2 = Date.UTC(y2, m2 - 1, d2);
	return Math.round((ms2 - ms1) / 86_400_000);
}

/**
 * Returns the Monday..Sunday YYYY-MM-DD week range containing `todayDate`.
 */
export function getIsoWeekBounds(todayDate: string): { weekStart: string; weekEnd: string } {
	if (!isValidIsoDate(todayDate)) {
		throw new Error(`Invalid ISO date: ${todayDate}`);
	}
	const [y, m, d] = todayDate.split('-').map(Number);
	const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
	const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
	const weekStart = addDaysToIsoDate(todayDate, offsetToMonday);
	const weekEnd = addDaysToIsoDate(weekStart, 6);
	return { weekStart, weekEnd };
}

/**
 * Converts Excel/Google Sheets serial date numbers (1900 date system, incl. Lotus leap-year offset)
 * into ISO YYYY-MM-DD (date-only) or UTC ISO timestamp when fractional time is present.
 */
export function convertSpreadsheetSerialDate(serial: number): {
	isoDate: string;
	isoTimestamp: string;
	hasTimeComponent: boolean;
} {
	if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) {
		throw new Error(`Unsupported spreadsheet serial date: ${serial}`);
	}
	const wholeDays = Math.floor(serial);
	const fraction = serial - wholeDays;
	const adjustedDays = wholeDays < 60 ? wholeDays + 1 : wholeDays;
	const baseUtcMs = Date.UTC(1899, 11, 30) + adjustedDays * 86_400_000;
	const timeMs = Math.round(fraction * 86_400_000);
	const fullDate = new Date(baseUtcMs + timeMs);
	return {
		isoDate: new Date(baseUtcMs).toISOString().slice(0, 10),
		isoTimestamp: fullDate.toISOString(),
		hasTimeComponent: fraction > 1e-6
	};
}
