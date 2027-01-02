<script lang="ts">
	import { cn } from '#lib/utils/cn';
	import type { ResumeContent, ResumeStyle } from '#lib/resume/schema';
	import ResumeSheet from './ResumeSheet.svelte';

	interface Props {
		content: ResumeContent;
		style: ResumeStyle;
		class?: string;
	}

	let { content, style, class: className = '' }: Props = $props();

	let container = $state<HTMLDivElement | null>(null);
	let scale = $state(0.3);
	// Lazy-mount the full sheet only when the card approaches the viewport:
	// a library of N resumes otherwise mounts N complete documents on load.
	let visible = $state(false);

	$effect(() => {
		if (!container || visible) return;
		const rect = container.getBoundingClientRect();
		if (rect.bottom > -200 && rect.top < window.innerHeight + 200) {
			visible = true;
			return;
		}
		const obs = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					visible = true;
					obs.disconnect();
				}
			},
			{ rootMargin: '200px' }
		);
		obs.observe(container);
		return () => obs.disconnect();
	});

	$effect(() => {
		if (!container) return;
		const update = () => {
			if (container && container.clientWidth > 0) {
				scale = container.clientWidth / 794;
			}
		};
		update();
		const obs = new ResizeObserver(update);
		obs.observe(container);
		return () => obs.disconnect();
	});
</script>

<div
	bind:this={container}
	aria-hidden="true"
	class={cn(
		'relative aspect-[210/297] w-full overflow-hidden border border-[var(--border-hairline)] bg-white shadow-[var(--shadow-sm)]',
		className
	)}
>
	{#if visible}
		<div
			class="pointer-events-none absolute top-0 left-0 origin-top-left"
			style="width: 794px; transform: scale({scale});"
		>
			<ResumeSheet {content} {style} interactive={false} class="[&_.resume-paper]:shadow-none!" />
		</div>
	{/if}
</div>
