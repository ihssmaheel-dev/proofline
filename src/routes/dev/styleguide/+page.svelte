<script lang="ts">
	import {
		Button,
		Checkbox,
		Dialog,
		Drawer,
		EmptyState,
		FileInput,
		Input,
		Select,
		StatusBadge,
		Textarea,
		type SelectOption
	} from '#lib/components/ui';

	let sampleDialogOpen = $state(false);
	let sampleDrawerOpen = $state(false);
	let sampleStage = $state('applied');
	let sampleConfirmed = $state(false);
	let sampleText = $state('');

	const stageOptions: SelectOption[] = [
		{ value: 'saved', label: 'Saved Draft' },
		{ value: 'applied', label: 'Applied' },
		{ value: 'interview', label: 'Interview' },
		{ value: 'offer', label: 'Offer' }
	];
</script>

<svelte:head>
	<title>Styleguide — Proofline</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-6 p-6">
	<div>
		<h1 class="text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
			Proofline Component Styleguide
		</h1>
		<p class="mt-1 text-[13px] text-[var(--text-secondary)]">
			Unified Operate-Mode tokens and styled custom form/overlay primitives (zero native OS form
			widgets).
		</p>
	</div>

	<section
		class="space-y-4 rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5 shadow-[var(--shadow-sm)]"
	>
		<h2 class="text-[14px] font-semibold">Buttons & Status Badges</h2>
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="primary">Primary Action</Button>
			<Button variant="secondary">Secondary</Button>
			<Button variant="ghost">Ghost</Button>
			<Button variant="danger">Danger</Button>
			<Button variant="primary" pending>Saving...</Button>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<StatusBadge dot>Neutral</StatusBadge>
			<StatusBadge dot tone="brand">Cobalt / Active</StatusBadge>
			<StatusBadge dot tone="positive">Emerald / Verified</StatusBadge>
			<StatusBadge dot tone="warning">Amber / Review</StatusBadge>
			<StatusBadge dot tone="critical">Rose / Critical</StatusBadge>
			<StatusBadge dot tone="info">Info</StatusBadge>
		</div>
	</section>

	<section
		class="space-y-4 rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5 shadow-[var(--shadow-sm)]"
	>
		<h2 class="text-[14px] font-semibold">Styled Form Primitives</h2>
		<div class="grid gap-4 sm:grid-cols-2">
			<div>
				<label
					for="sg-input"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Input (controlled)
				</label>
				<Input id="sg-input" bind:value={sampleText} placeholder="Search roles or companies..." />
			</div>
			<div>
				<label
					for="sg-select"
					class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
				>
					Bits UI Select
				</label>
				<Select id="sg-select" bind:value={sampleStage} options={stageOptions} />
			</div>
		</div>

		<div>
			<label
				for="sg-textarea"
				class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]"
			>
				Textarea
			</label>
			<Textarea id="sg-textarea" rows={2} placeholder="Private interview debrief notes..." />
		</div>

		<div class="flex flex-wrap items-center justify-between gap-4">
			<Checkbox
				bind:checked={sampleConfirmed}
				label="Bits UI Checkbox (submission integrity confirmation)"
			/>
			<div class="w-full sm:w-72">
				<FileInput id="sg-file" name="sampleFile" />
			</div>
		</div>
	</section>

	<section
		class="space-y-4 rounded-[var(--radius-surface)] border border-[var(--border-hairline)] bg-[var(--bg-raised)] p-5 shadow-[var(--shadow-sm)]"
	>
		<h2 class="text-[14px] font-semibold">Adaptive Dialog (Mobile Bottom Sheet) & Drawer</h2>
		<div class="flex flex-wrap gap-2">
			<Button variant="secondary" onclick={() => (sampleDialogOpen = true)}>
				Open Dialog / Sheet
			</Button>
			<Button variant="secondary" onclick={() => (sampleDrawerOpen = true)}>Open Drawer</Button>
		</div>
	</section>

	<EmptyState
		title="Structured Empty State"
		description="Clean explanation and crisp single CTA when filtered collections have zero matching items."
	>
		{#snippet action()}
			<Button variant="primary" size="sm">Primary CTA</Button>
		{/snippet}
	</EmptyState>
</div>

<Dialog
	bind:open={sampleDialogOpen}
	title="Adaptive Overlay"
	description="Centered dialog on desktop, native slide-up bottom sheet on mobile viewports."
>
	<p class="text-[13px] text-[var(--text-secondary)]">
		Resize below 768px or switch to mobile device emulation to preview the bottom sheet handle bar.
	</p>
	{#snippet footer()}
		<Button variant="secondary" onclick={() => (sampleDialogOpen = false)}>Close</Button>
	{/snippet}
</Dialog>

<Drawer bind:open={sampleDrawerOpen} title="Inspector Drawer" subtitle="Detail panel">
	<p class="text-[13px] text-[var(--text-secondary)]">
		Slide-over panel on desktop, full bottom sheet on mobile.
	</p>
</Drawer>
