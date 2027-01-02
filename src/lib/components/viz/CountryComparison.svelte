<script lang="ts">
	import { cn } from '#lib/utils/cn';
	import { countryDisplayName, isPriorityRegionCountry } from './helpers';

	export interface CountryStat {
		country: string;
		activeJobs: number;
		archivedJobs: number;
		apps: number;
		explicitSponsor: number;
	}

	let {
		rows,
		class: className = ''
	}: {
		rows: readonly CountryStat[];
		class?: string;
	} = $props();

	let maxMetric = $derived(Math.max(1, ...rows.flatMap((r) => [r.activeJobs, r.apps])));
</script>

<div class={cn('space-y-3', className)}>
	<div class="flex flex-wrap items-center gap-4 text-[11.5px] text-[var(--text-muted)]">
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px] bg-[var(--chart-cobalt-4)]" aria-hidden="true"></span>
			<span>Submitted applications</span>
		</span>
		<span class="inline-flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px] bg-[var(--chart-cobalt-1)]" aria-hidden="true"></span>
			<span>Active opportunities</span>
		</span>
	</div>

	<div class="space-y-3.5">
		{#each rows as row (row.country)}
			{const appsPct = $derived(row.apps > 0 ? Math.round((row.apps / maxMetric) * 100) : 0)}
			{const jobsPct = $derived(
				row.activeJobs > 0 ? Math.round((row.activeJobs / maxMetric) * 100) : 0
			)}
			<div class="space-y-1.5">
				<div class="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
					<div class="flex items-center gap-2">
						<a
							href="/opportunities?country={encodeURIComponent(row.country)}"
							class="font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
						>
							{countryDisplayName(row.country)}
						</a>
						{#if isPriorityRegionCountry(row.country)}
							<span class="font-mono text-[10.5px] text-[var(--accent)]">Target market</span>
						{/if}
						{#if row.explicitSponsor > 0}
							<span class="font-mono text-[10.5px] text-[var(--status-positive-fg)] tabular-nums">
								{row.explicitSponsor} sponsor
							</span>
						{/if}
					</div>

					<div class="flex items-center gap-2 font-mono text-[11.5px] tabular-nums">
						<a
							href="/applications?q={encodeURIComponent(row.country)}"
							class="font-semibold text-[var(--text-primary)] hover:underline"
						>
							{row.apps} apps
						</a>
						<span class="text-[var(--text-muted)]">·</span>
						<a
							href="/opportunities?country={encodeURIComponent(row.country)}"
							class="text-[var(--text-secondary)] hover:underline"
						>
							{row.activeJobs} active
						</a>
						{#if row.archivedJobs > 0}
							<span class="text-[var(--text-muted)]">({row.archivedJobs} arch.)</span>
						{/if}
					</div>
				</div>

				<!-- Paired bars (no inflated minimum on 0) -->
				<div class="space-y-1">
					<div class="h-1.5 w-full overflow-hidden rounded-[3px] bg-[var(--chart-track)]">
						{#if appsPct > 0}
							<div
								class="h-full rounded-[3px] bg-[var(--chart-cobalt-4)] transition-all duration-200"
								style:width="{appsPct}%"
							></div>
						{/if}
					</div>
					<div class="h-1.5 w-full overflow-hidden rounded-[3px] bg-[var(--chart-track)]">
						{#if jobsPct > 0}
							<div
								class="h-full rounded-[3px] bg-[var(--chart-cobalt-1)] transition-all duration-200"
								style:width="{jobsPct}%"
							></div>
						{/if}
					</div>
				</div>
			</div>
		{/each}
	</div>
</div>
