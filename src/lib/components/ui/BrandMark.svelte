<script lang="ts">
	interface Props {
		class?: string;
	}

	let { class: className = 'size-4' }: Props = $props();
</script>

<svg viewBox="0 0 32 32" fill="none" aria-hidden="true" class={className}>
	<path
		d="M9.5 19.5V8H17.5a5.75 5.75 0 0 1 0 11.5H9.5"
		stroke="currentColor"
		stroke-width="2.75"
		stroke-linecap="round"
		stroke-linejoin="round"
	/>
	<path d="M9.5 24.5h9.5" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" />
	<circle cx="23.5" cy="24.5" r="2.1" fill="#3B82F6" />
</svg>
