<script lang="ts">
	import type { ContactKind } from '#lib/resume/schema';
	import {
		Globe as GlobeIcon,
		Link as LinkIcon,
		Mail as MailIcon,
		MapPin as MapPinIcon,
		Phone as PhoneIcon
	} from '@lucide/svelte';

	interface Props {
		kind: ContactKind;
		class?: string;
	}

	let { kind, class: className = 'contact-ico' }: Props = $props();
</script>

{#if kind === 'email'}
	<MailIcon class={className} />
{:else if kind === 'phone'}
	<PhoneIcon class={className} />
{:else if kind === 'location'}
	<MapPinIcon class={className} />
{:else if kind === 'website'}
	<GlobeIcon class={className} />
{:else if kind === 'github'}
	<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class={className}>
		<path
			d="M12 0.3C5.37 0.3 0 5.67 0 12.3c0 5.3 3.44 9.8 8.21 11.39 0.6 0.11 0.82-0.26 0.82-0.58 0-0.29-0.01-1.05-0.02-2.06-3.34 0.73-4.04-1.61-4.04-1.61-0.55-1.39-1.33-1.76-1.33-1.76-1.09-0.74 0.08-0.73 0.08-0.73 1.21 0.08 1.84 1.24 1.84 1.24 1.07 1.84 2.81 1.31 3.5 1 0.11-0.78 0.42-1.31 0.76-1.61-2.67-0.3-5.47-1.33-5.47-5.93 0-1.31 0.47-2.38 1.24-3.22-0.12-0.3-0.54-1.52 0.12-3.18 0 0 1.01-0.32 3.3 1.23 0.96-0.27 1.98-0.4 3-0.4 1.02 0 2.04 0.13 3 0.4 2.29-1.55 3.3-1.23 3.3-1.23 0.66 1.66 0.24 2.88 0.12 3.18 0.77 0.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92 0.43 0.37 0.81 1.1 0.81 2.22 0 1.6-0.01 2.9-0.01 3.29 0 0.32 0.22 0.7 0.83 0.58C20.57 22.1 24 17.6 24 12.3 24 5.67 18.63 0.3 12 0.3Z"
		/>
	</svg>
{:else if kind === 'linkedin'}
	<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class={className}>
		<path
			d="M20.45 20.45h-3.55v-5.57c0-1.33-0.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.36V9h3.41v1.56h0.05c0.48-0.9 1.64-1.85 3.37-1.85 3.6 0 4.26 2.37 4.26 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C0.79 0 0 0.77 0 1.73v20.54C0 23.23 0.79 24 1.77 24h20.45c0.98 0 1.78-0.77 1.78-1.73V1.73C24 0.77 23.2 0 22.22 0Z"
		/>
	</svg>
{:else if kind === 'x'}
	<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class={className}>
		<path
			d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z"
		/>
	</svg>
{:else}
	<LinkIcon class={className} />
{/if}
