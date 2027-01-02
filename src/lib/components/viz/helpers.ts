export const COUNTRY_META: Record<string, { name: string; priorityRegion: boolean }> = {
	AE: { name: 'UAE', priorityRegion: true },
	SG: { name: 'Singapore', priorityRegion: true },
	JP: { name: 'Japan', priorityRegion: true },
	DE: { name: 'Germany (EU)', priorityRegion: true },
	NL: { name: 'Netherlands (EU)', priorityRegion: true },
	IE: { name: 'Ireland (EU)', priorityRegion: true },
	FR: { name: 'France (EU)', priorityRegion: true },
	SE: { name: 'Sweden (EU)', priorityRegion: true },
	ES: { name: 'Spain (EU)', priorityRegion: true },
	CH: { name: 'Switzerland (Europe)', priorityRegion: true },
	GB: { name: 'United Kingdom', priorityRegion: false },
	SA: { name: 'Saudi Arabia', priorityRegion: false },
	IN: { name: 'India', priorityRegion: false },
	US: { name: 'United States', priorityRegion: false },
	CA: { name: 'Canada', priorityRegion: false },
	AU: { name: 'Australia', priorityRegion: false }
};

export function countryDisplayName(code: string): string {
	return COUNTRY_META[code]?.name ?? code;
}

export function isPriorityRegionCountry(code: string): boolean {
	return Boolean(COUNTRY_META[code]?.priorityRegion);
}

export interface DotMatrixWeek {
	weekStart: string;
	weekEnd: string;
	count: number;
	isCurrentWeek: boolean;
	isPartialWeek: boolean;
}

export interface DotMatrixColumn extends DotMatrixWeek {
	label: string;
	blocksFilled: number;
}

export function computeDotMatrixColumns(
	weeks: readonly DotMatrixWeek[],
	maxVisualBlocks = 10
): { columns: DotMatrixColumn[]; maxCount: number; blocksPerColumn: number } {
	const maxCount = Math.max(0, ...weeks.map((w) => w.count));
	const blocksPerColumn =
		maxCount <= maxVisualBlocks ? Math.max(4, maxCount || 4) : maxVisualBlocks;

	const columns = weeks.map((w) => {
		let blocksFilled = 0;
		if (w.count > 0) {
			blocksFilled =
				maxCount <= blocksPerColumn
					? w.count
					: Math.max(1, Math.round((w.count / maxCount) * blocksPerColumn));
		}
		return {
			...w,
			label: w.weekStart.slice(5),
			blocksFilled
		};
	});

	return { columns, maxCount, blocksPerColumn };
}

export interface FunnelStepInput {
	stage: string;
	count: number;
}

export interface ComputedFunnelStep extends FunnelStepInput {
	pctOfTop: number | null;
	stepRatioLabel: string;
	widthPct: number;
}

export function computeFunnelMetrics(steps: readonly FunnelStepInput[]): ComputedFunnelStep[] {
	const top = steps[0]?.count ?? 0;
	return steps.map((step, idx) => {
		const prev = idx > 0 ? (steps[idx - 1]?.count ?? 0) : step.count;
		const pctOfTop = top > 0 ? Math.round((step.count / top) * 1000) / 10 : null;
		let stepRatioLabel = 'Cohort base';
		if (idx > 0) {
			if (prev === 0 && step.count === 0) {
				stepRatioLabel = '—';
			} else if (prev > 0 && step.count <= prev) {
				const stepPct = Math.round((step.count / prev) * 100);
				stepRatioLabel = `${step.count}/${prev} (${stepPct}%)`;
			} else {
				stepRatioLabel = `${step.count} recorded`;
			}
		}
		const widthPct = top > 0 ? Math.round((step.count / top) * 100) : 0;
		return {
			...step,
			pctOfTop,
			stepRatioLabel,
			widthPct
		};
	});
}

export function formatCountDelta(current: number, prior: number, unit = ''): string {
	const diff = current - prior;
	const suffix = unit ? ` ${unit}` : '';
	if (diff === 0) return `Same as prior period (${prior}${suffix})`;
	const sign = diff > 0 ? '+' : '';
	return `${sign}${diff}${suffix} vs prior (${prior})`;
}

export interface HeatmapDayCell {
	date: string;
	attemptsCount: number;
	uniqueItemsCount: number;
	dayOfWeek: number; // 0 = Sun .. 6 = Sat
	isToday: boolean;
}

export function alignHeatmapColumns(
	days: readonly HeatmapDayCell[]
): Array<Array<HeatmapDayCell | null>> {
	if (days.length === 0) return [];
	// Align Monday-first columns cleanly (Mon = 0 .. Sun = 6)
	const toMonFirst = (dow: number) => (dow === 0 ? 6 : dow - 1);
	const firstPad = toMonFirst(days[0].dayOfWeek);
	const cells: Array<HeatmapDayCell | null> = [
		...Array.from<null>({ length: firstPad }).fill(null),
		...days
	];
	const cols: Array<Array<HeatmapDayCell | null>> = [];
	for (let i = 0; i < cells.length; i += 7) {
		const week = cells.slice(i, i + 7);
		while (week.length < 7) week.push(null);
		cols.push(week);
	}
	return cols;
}
