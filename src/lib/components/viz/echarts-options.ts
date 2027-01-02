import type { EChartsCoreOption } from 'echarts/core';
import { countryDisplayName, type DotMatrixWeek, type HeatmapDayCell } from './helpers';

export interface ChartThemeTokens {
	textPrimary: string;
	textSecondary: string;
	textMuted: string;
	gridLine: string;
	track: string;
	bgElevated: string;
	bgRaised: string;
	borderControl: string;
	accent: string;
	cobalt1: string;
	cobalt2: string;
	cobalt3: string;
	cobalt4: string;
	cobalt5: string;
	positive: string;
	amber: string;
	muted: string;
	isDark: boolean;
}

function baseTooltip(t: ChartThemeTokens) {
	return {
		backgroundColor: t.bgElevated,
		borderColor: t.borderControl,
		borderWidth: 1,
		textStyle: {
			color: t.textPrimary,
			fontFamily: 'Mona Sans Variable, Mona Sans, sans-serif',
			fontSize: 12
		}
	};
}

export function buildSparklineOption(
	points: readonly { label: string; value: number; detail?: string; isCurrent?: boolean }[],
	t: ChartThemeTokens
): EChartsCoreOption {
	return {
		tooltip: {
			trigger: 'axis',
			...baseTooltip(t),
			confine: true,
			formatter: (raw: unknown) => {
				const arr = Array.isArray(raw) ? raw : [raw];
				const p = (arr[0] ?? {}) as { dataIndex?: number; value?: number };
				const pt = points[p.dataIndex ?? 0];
				if (!pt) return '';
				return `${pt.detail ?? pt.label}<br/><strong>${pt.value}</strong> submitted`;
			}
		},
		grid: { left: 8, right: 8, top: 10, bottom: 22, containLabel: false },
		xAxis: {
			type: 'category',
			data: points.map((p) => p.label),
			boundaryGap: false,
			axisLine: { lineStyle: { color: t.gridLine } },
			axisTick: { show: false },
			axisLabel: { color: t.textMuted, fontSize: 10, margin: 6 }
		},
		yAxis: {
			type: 'value',
			minInterval: 1,
			show: false
		},
		series: [
			{
				type: 'line',
				smooth: 0.25,
				symbol: 'circle',
				symbolSize: (_val: unknown, params: { dataIndex: number }) =>
					points[params.dataIndex]?.isCurrent ? 7 : 5,
				data: points.map((p) => p.value),
				lineStyle: { width: 2, color: t.cobalt4 },
				itemStyle: { color: t.cobalt4, borderColor: t.bgRaised, borderWidth: 1.5 },
				areaStyle: {
					color: {
						type: 'linear',
						x: 0,
						y: 0,
						x2: 0,
						y2: 1,
						colorStops: [
							{
								offset: 0,
								color: t.isDark ? 'rgba(255, 122, 82, 0.22)' : 'rgba(200, 64, 27, 0.16)'
							},
							{ offset: 1, color: 'rgba(200, 64, 27, 0)' }
						]
					}
				}
			}
		]
	};
}

export function buildMomentumBarLineOption(
	weeks: readonly DotMatrixWeek[],
	t: ChartThemeTokens
): EChartsCoreOption {
	const labels = weeks.map((w) => `${w.weekStart.slice(5)}${w.isPartialWeek ? '*' : ''}`);
	const values = weeks.map((w) => w.count);
	return {
		color: [t.cobalt2, t.cobalt5],
		tooltip: {
			trigger: 'axis',
			...baseTooltip(t),
			confine: true,
			formatter: (raw: unknown) => {
				const arr = Array.isArray(raw) ? raw : [raw];
				const p = (arr[0] ?? {}) as { dataIndex?: number };
				const w = weeks[p.dataIndex ?? 0];
				if (!w) return '';
				return `<div style="font-weight:600">${w.weekStart} .. ${w.weekEnd}${w.isPartialWeek ? ' (partial)' : ''}</div><div><strong>${w.count}</strong> submitted</div>`;
			}
		},
		legend: {
			top: 0,
			right: 0,
			itemWidth: 10,
			itemHeight: 10,
			textStyle: { color: t.textSecondary, fontSize: 11 },
			data: ['Submitted', 'Pace curve']
		},
		grid: { left: 28, right: 12, top: 34, bottom: 26, containLabel: false },
		xAxis: {
			type: 'category',
			data: labels,
			axisLine: { lineStyle: { color: t.gridLine } },
			axisTick: { show: false },
			axisLabel: { color: t.textMuted, fontSize: 11 }
		},
		yAxis: {
			type: 'value',
			minInterval: 1,
			splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
			axisLabel: { color: t.textMuted, fontSize: 11 }
		},
		series: [
			{
				name: 'Submitted',
				type: 'bar',
				barMaxWidth: 28,
				data: weeks.map((w) => ({
					value: w.count,
					itemStyle: {
						color: w.isCurrentWeek ? t.cobalt4 : t.cobalt2,
						borderRadius: [4, 4, 0, 0]
					}
				}))
			},
			{
				name: 'Pace curve',
				type: 'line',
				smooth: 0.3,
				symbolSize: 6,
				data: values,
				lineStyle: { width: 2, color: t.cobalt5, type: 'dashed' },
				itemStyle: { color: t.cobalt5 }
			}
		]
	};
}

export function buildConversionFunnelOption(
	steps: readonly { stage: string; count: number }[],
	t: ChartThemeTokens
): EChartsCoreOption {
	const top = Math.max(1, steps[0]?.count ?? 0);
	const stageColors = [t.cobalt4, t.cobalt3, t.cobalt2, t.positive];

	return {
		tooltip: {
			trigger: 'item',
			...baseTooltip(t),
			confine: true,
			formatter: (raw: unknown) => {
				const p = raw as { name?: string; value?: number };
				const val = p.value ?? 0;
				const pct = steps[0]?.count ? Math.round((val / steps[0].count) * 100) : 0;
				return `<strong>${p.name ?? ''}</strong><br/>${val} applications (${pct}% of cohort)`;
			}
		},
		series: [
			{
				type: 'funnel',
				left: '6%',
				right: '6%',
				top: 14,
				bottom: 14,
				width: '88%',
				min: 0,
				max: top,
				minSize: '18%',
				maxSize: '100%',
				sort: 'none',
				gap: 4,
				label: {
					show: true,
					position: 'inside',
					color: '#ffffff',
					fontWeight: 600,
					fontSize: 12,
					formatter: (p: { name: string; value: number }) => `${p.name}: ${p.value}`
				},
				itemStyle: {
					borderColor: t.bgRaised,
					borderWidth: 1,
					borderRadius: 4
				},
				data: steps.map((s, idx) => ({
					name: s.stage,
					value: s.count,
					itemStyle: { color: stageColors[idx % stageColors.length] }
				}))
			}
		]
	};
}

export function buildCountryBarsOption(
	rows: readonly { country: string; activeJobs: number; apps: number; explicitSponsor: number }[],
	t: ChartThemeTokens
): EChartsCoreOption {
	const ordered = [...rows].slice(0, 8).reverse();
	return {
		tooltip: {
			trigger: 'axis',
			axisPointer: { type: 'shadow' },
			...baseTooltip(t),
			confine: true
		},
		legend: {
			top: 0,
			left: 0,
			itemWidth: 10,
			itemHeight: 10,
			textStyle: { color: t.textSecondary, fontSize: 11 },
			data: ['Submitted Apps', 'Active Leads', 'Explicit Sponsor']
		},
		grid: { left: 106, right: 18, top: 32, bottom: 20, containLabel: false },
		xAxis: {
			type: 'value',
			minInterval: 1,
			splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
			axisLabel: { color: t.textMuted, fontSize: 11 }
		},
		yAxis: {
			type: 'category',
			data: ordered.map((r) => countryDisplayName(r.country)),
			axisLine: { lineStyle: { color: t.gridLine } },
			axisTick: { show: false },
			axisLabel: { color: t.textPrimary, fontSize: 11.5 }
		},
		series: [
			{
				name: 'Submitted Apps',
				type: 'bar',
				barMaxWidth: 11,
				data: ordered.map((r) => r.apps),
				itemStyle: { color: t.cobalt4, borderRadius: [0, 3, 3, 0] }
			},
			{
				name: 'Active Leads',
				type: 'bar',
				barMaxWidth: 11,
				data: ordered.map((r) => r.activeJobs),
				itemStyle: { color: t.cobalt2, borderRadius: [0, 3, 3, 0] }
			},
			{
				name: 'Explicit Sponsor',
				type: 'bar',
				barMaxWidth: 11,
				data: ordered.map((r) => r.explicitSponsor),
				itemStyle: { color: t.positive, borderRadius: [0, 3, 3, 0] }
			}
		]
	};
}

export function buildSponsorshipDonutOption(
	sponsorship: {
		explicitSponsor: number;
		employerPossible: number;
		relocationOnly: number;
		unknown: number;
		notNeeded: number;
		notOffered: number;
	},
	t: ChartThemeTokens
): EChartsCoreOption {
	const slices = [
		{ name: 'Role sponsor confirmed', value: sponsorship.explicitSponsor, color: t.positive },
		{ name: 'Employer possible', value: sponsorship.employerPossible, color: t.cobalt4 },
		{ name: 'Relocation only', value: sponsorship.relocationOnly, color: t.cobalt2 },
		{ name: 'Unknown / Verify first', value: sponsorship.unknown, color: t.amber },
		{ name: 'Domestic / Not required', value: sponsorship.notNeeded, color: t.cobalt3 },
		{ name: 'No sponsorship', value: sponsorship.notOffered, color: t.muted }
	].filter((s) => s.value > 0);

	return {
		tooltip: {
			trigger: 'item',
			...baseTooltip(t),
			confine: true,
			formatter: '{b}: <strong>{c}</strong> ({d}%)'
		},
		legend: {
			orient: 'vertical',
			right: 4,
			top: 'middle',
			itemWidth: 9,
			itemHeight: 9,
			textStyle: { color: t.textSecondary, fontSize: 11.5 }
		},
		series: [
			{
				type: 'pie',
				radius: ['52%', '76%'],
				center: ['28%', '50%'],
				avoidLabelOverlap: true,
				label: { show: false },
				itemStyle: {
					borderColor: t.bgRaised,
					borderWidth: 2
				},
				data: slices.map((s) => ({
					name: s.name,
					value: s.value,
					itemStyle: { color: s.color }
				}))
			}
		]
	};
}

export function buildPracticeHeatmapOption(
	days: readonly HeatmapDayCell[],
	t: ChartThemeTokens
): EChartsCoreOption {
	const rangeStart = days[0]?.date ?? '2026-12-01';
	const rangeEnd = days[days.length - 1]?.date ?? '2026-12-30';
	const maxVal = Math.max(3, ...days.map((d) => d.attemptsCount));

	return {
		tooltip: {
			...baseTooltip(t),
			confine: true,
			formatter: (raw: unknown) => {
				const p = raw as { value?: [string, number] };
				const date = p.value?.[0] ?? '';
				const cnt = p.value?.[1] ?? 0;
				return `<span style="font-family:monospace">${date}</span><br/><strong>${cnt}</strong> practice attempt${cnt === 1 ? '' : 's'}`;
			}
		},
		visualMap: {
			min: 0,
			max: maxVal,
			show: true,
			orient: 'horizontal',
			left: 'center',
			bottom: 2,
			itemWidth: 12,
			itemHeight: 10,
			textStyle: { color: t.textMuted, fontSize: 10.5 },
			inRange: {
				color: [t.track, t.cobalt1, t.cobalt2, t.cobalt4]
			}
		},
		calendar: {
			top: 26,
			left: 34,
			right: 16,
			bottom: 40,
			cellSize: ['auto', 22],
			range: [rangeStart, rangeEnd],
			splitLine: { lineStyle: { color: t.gridLine, width: 1 } },
			itemStyle: {
				color: t.track,
				borderWidth: 2,
				borderColor: t.bgRaised
			},
			dayLabel: { color: t.textMuted, fontSize: 10, firstDay: 1 },
			monthLabel: { color: t.textSecondary, fontSize: 11 }
		},
		series: [
			{
				type: 'heatmap',
				coordinateSystem: 'calendar',
				data: days.map((d) => [d.date, d.attemptsCount])
			}
		]
	};
}

export function buildCategoryRadarOrBarOption(
	categories: readonly { label: string; itemsTotal: number; practiced: number; attempts: number }[],
	t: ChartThemeTokens
): EChartsCoreOption {
	if (categories.length >= 3) {
		return {
			tooltip: {
				...baseTooltip(t),
				confine: true
			},
			radar: {
				radius: '64%',
				indicator: categories.map((c) => ({
					name: `${c.label}\n(${c.practiced}/${c.itemsTotal})`,
					max: 100
				})),
				axisName: { color: t.textSecondary, fontSize: 11 },
				splitLine: { lineStyle: { color: t.gridLine } },
				splitArea: { show: false },
				axisLine: { lineStyle: { color: t.gridLine } }
			},
			series: [
				{
					type: 'radar',
					data: [
						{
							name: 'Lifetime Read %',
							value: categories.map((c) =>
								c.itemsTotal > 0 ? Math.round((c.practiced / c.itemsTotal) * 100) : 0
							),
							lineStyle: { color: t.cobalt4, width: 2 },
							itemStyle: { color: t.cobalt4 },
							areaStyle: {
								color: t.isDark ? 'rgba(255, 122, 82, 0.20)' : 'rgba(200, 64, 27, 0.16)'
							}
						}
					]
				}
			]
		};
	}

	return {
		tooltip: {
			trigger: 'axis',
			...baseTooltip(t),
			confine: true
		},
		grid: { left: 110, right: 20, top: 16, bottom: 24 },
		xAxis: {
			type: 'value',
			max: 100,
			axisLabel: { color: t.textMuted, formatter: '{value}%' },
			splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } }
		},
		yAxis: {
			type: 'category',
			data: categories.map((c) => c.label),
			axisLabel: { color: t.textPrimary, fontSize: 11.5 }
		},
		series: [
			{
				name: 'Lifetime Read %',
				type: 'bar',
				barMaxWidth: 18,
				data: categories.map((c) =>
					c.itemsTotal > 0 ? Math.round((c.practiced / c.itemsTotal) * 100) : 0
				),
				itemStyle: { color: t.cobalt4, borderRadius: [0, 4, 4, 0] }
			}
		]
	};
}

export function buildWeeklyPracticeOption(
	weeks: readonly {
		label: string;
		count: number;
		isCurrentWeek: boolean;
		isPartialWeek: boolean;
	}[],
	t: ChartThemeTokens
): EChartsCoreOption {
	return {
		tooltip: {
			trigger: 'axis',
			...baseTooltip(t),
			confine: true,
			formatter: (raw: unknown) => {
				const arr = Array.isArray(raw) ? raw : [raw];
				const p = (arr[0] ?? {}) as { dataIndex?: number };
				const w = weeks[p.dataIndex ?? 0];
				if (!w) return '';
				return `Week ${w.label}${w.isPartialWeek ? ' (partial)' : ''}<br/><strong>${w.count}</strong> attempts`;
			}
		},
		grid: { left: 28, right: 12, top: 18, bottom: 24 },
		xAxis: {
			type: 'category',
			data: weeks.map((w) => `${w.label}${w.isPartialWeek ? '*' : ''}`),
			axisLine: { lineStyle: { color: t.gridLine } },
			axisTick: { show: false },
			axisLabel: { color: t.textMuted, fontSize: 11 }
		},
		yAxis: {
			type: 'value',
			minInterval: 1,
			splitLine: { lineStyle: { color: t.gridLine, type: 'dashed' } },
			axisLabel: { color: t.textMuted, fontSize: 11 }
		},
		series: [
			{
				type: 'line',
				smooth: 0.25,
				symbolSize: 7,
				data: weeks.map((w) => w.count),
				lineStyle: { color: t.cobalt4, width: 2 },
				itemStyle: { color: t.cobalt4 },
				areaStyle: {
					color: {
						type: 'linear',
						x: 0,
						y: 0,
						x2: 0,
						y2: 1,
						colorStops: [
							{ offset: 0, color: t.isDark ? 'rgba(255,122,82,0.22)' : 'rgba(200,64,27,0.16)' },
							{ offset: 1, color: 'rgba(200,64,27,0)' }
						]
					}
				}
			}
		]
	};
}
