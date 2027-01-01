<script lang="ts">
	import AppShell from '#lib/components/domain/AppShell.svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
</script>

<AppShell
	ownerName={data.ownerName}
	lastSyncLabel={data.lastSyncLabel}
	lastSyncStatus={data.lastSyncStatus}
	density={data.density}
	themePref={data.theme}
	navCounts={data.navCounts}
>
	{@render children()}
</AppShell>
