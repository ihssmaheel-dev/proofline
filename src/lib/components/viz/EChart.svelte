<script lang="ts">
	import * as echarts from 'echarts/core';
	import {
		BarChart,
		FunnelChart,
		HeatmapChart,
		LineChart,
		PieChart,
		RadarChart
	} from 'echarts/charts';
	import {
		CalendarComponent,
		GridComponent,
		LegendComponent,
		RadarComponent,
		TooltipComponent,
		VisualMapComponent
	} from 'echarts/components';
	import { CanvasRenderer } from 'echarts/renderers';
	import type { EChartsCoreOption } from 'echarts/core';
	import { cn } from '#lib/utils/cn';
	import type { ChartThemeTokens } from './echarts-options';

	echarts.use([
		BarChart,
		LineChart,
		FunnelChart,
		PieChart,
		HeatmapChart,
		RadarChart,
		GridComponent,
		TooltipComponent,
		LegendComponent,
		VisualMapComponent,
		CalendarComponent,
		RadarComponent,
		CanvasRenderer
	]);

	let {
		buildOption,
		height = 250,
		ariaLabel,
		onItemClick,
		class: className = ''
	}: {
		buildOption: (theme: ChartThemeTokens) => EChartsCoreOption;
		height?: number;
		ariaLabel: string;
		onItemClick?: (params: { name: string; seriesName?: string; dataIndex: number }) => void;
		class?: string;
	} = $props();

	let containerEl = $state<HTMLDivElement | null>(null);
	let themeTick = $state(0);

	function readTokens(): ChartThemeTokens {
		const root = document.documentElement;
		const cs = getComputedStyle(root);
		const read = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
		const isDark = root.classList.contains('dark');
		return {
			textPrimary: read('--text-primary', isDark ? '#f3f4f6' : '#111318'),
			textSecondary: read('--text-secondary', isDark ? '#a1a9b5' : '#5c6370'),
			textMuted: read('--text-muted', isDark ? '#8e96a4' : '#6e7685'),
			gridLine: read('--chart-grid', isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'),
			track: read('--chart-track', isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.07)'),
			bgElevated: read('--bg-elevated', isDark ? '#1a1d21' : '#ffffff'),
			bgRaised: read('--bg-raised', isDark ? '#121417' : '#ffffff'),
			borderControl: read(
				'--border-control',
				isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)'
			),
			accent: read('--accent', isDark ? '#FFA184' : '#B23A12'),
			cobalt1: read('--chart-cobalt-1', isDark ? '#E9C46A' : '#E9C46A'),
			cobalt2: read('--chart-cobalt-2', isDark ? '#FF7A52' : '#E4572E'),
			cobalt3: read('--chart-cobalt-3', isDark ? '#E4572E' : '#C8401B'),
			cobalt4: read('--chart-cobalt-4', isDark ? '#5CC98D' : '#177245'),
			cobalt5: read('--chart-cobalt-5', isDark ? '#EFE7D7' : '#1A1712'),
			positive: read('--chart-positive', isDark ? '#5CC98D' : '#177245'),
			amber: read('--status-warning-fg', isDark ? '#fbbf24' : '#b45309'),
			muted: read('--chart-muted', isDark ? '#64748b' : '#94a3b8'),
			isDark
		};
	}

	$effect(() => {
		if (typeof window === 'undefined') return;
		let lastState = `${document.documentElement.classList.contains('dark')}:${document.documentElement.getAttribute('data-theme') ?? ''}`;
		const observer = new MutationObserver(() => {
			const nextState = `${document.documentElement.classList.contains('dark')}:${document.documentElement.getAttribute('data-theme') ?? ''}`;
			if (nextState !== lastState) {
				lastState = nextState;
				themeTick += 1;
			}
		});
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class', 'data-theme']
		});
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!containerEl || typeof window === 'undefined') return;
		const chart = echarts.init(containerEl, undefined, { renderer: 'canvas' });

		if (onItemClick) {
			chart.on('click', (params: unknown) => {
				const p = params as { name?: unknown; seriesName?: unknown; dataIndex?: unknown };
				if (typeof p.name === 'string') {
					onItemClick({
						name: p.name,
						seriesName: typeof p.seriesName === 'string' ? p.seriesName : undefined,
						dataIndex: typeof p.dataIndex === 'number' ? p.dataIndex : 0
					});
				}
			});
		}

		const resizeObserver = new ResizeObserver(() => {
			chart.resize();
		});
		resizeObserver.observe(containerEl);

		return () => {
			resizeObserver.disconnect();
			chart.dispose();
		};
	});

	$effect(() => {
		void themeTick;
		if (!containerEl || typeof window === 'undefined') return;
		const instance = echarts.getInstanceByDom(containerEl);
		if (!instance) return;
		const tokens = readTokens();
		const option = buildOption(tokens);
		instance.setOption(option, { notMerge: true });
	});
</script>

<div
	bind:this={containerEl}
	role="img"
	aria-label={ariaLabel}
	style:height="{height}px"
	class={cn('w-full min-w-0 overflow-hidden select-none', className)}
></div>
