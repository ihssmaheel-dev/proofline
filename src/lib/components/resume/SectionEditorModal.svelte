<script lang="ts">
	import { Button, Dialog, Input, Select, Textarea } from '#lib/components/ui';
	import {
		applyBoldWrap,
		findCustomSection,
		getSectionTitle,
		isCustomSectionKey
	} from '#lib/resume/format';
	import { entriesToText, parseEntriesText } from '#lib/resume/migrate';
	import type { CustomSection, ResumeEntry, ResumeSnapshot, SectionKey } from '#lib/resume/schema';
	import {
		ArrowDown as ArrowDownIcon,
		ArrowUp as ArrowUpIcon,
		Bold as BoldIcon,
		Check as CheckIcon,
		Copy as CopyIcon,
		Link2 as Link2Icon,
		Plus as PlusIcon,
		Trash2 as Trash2Icon
	} from '@lucide/svelte';

	type EntrySection = 'experience' | 'projects' | 'education';

	interface Props {
		open?: boolean;
		sectionKey: SectionKey | null;
		snapshot: ResumeSnapshot;
		onchange: () => void;
	}

	let { open = $bindable(false), sectionKey, snapshot = $bindable(), onchange }: Props = $props();

	let rawMode = $state(false);
	let rawDraft = $state('');

	const customSec = $derived(
		sectionKey && isCustomSectionKey(sectionKey)
			? findCustomSection(snapshot.content, sectionKey)
			: null
	);

	const isEntryBuiltin = $derived(
		sectionKey === 'experience' || sectionKey === 'projects' || sectionKey === 'education'
	);

	const headingTitle = $derived(
		sectionKey ? getSectionTitle(snapshot.content, sectionKey) : 'Section'
	);

	const LAYOUT_LABELS: Record<CustomSection['layout'], string> = {
		entries: 'Detailed Entries',
		list: 'Bullet List',
		text: 'Paragraph'
	};

	$effect(() => {
		if (open) {
			rawMode = false;
			rawDraft = '';
		}
	});

	function updateHeading(nextTitle: string) {
		if (!sectionKey) return;
		if (isCustomSectionKey(sectionKey)) {
			const c = findCustomSection(snapshot.content, sectionKey);
			if (c) c.title = nextTitle;
		}
		snapshot.content.sectionTitles = {
			...snapshot.content.sectionTitles,
			[sectionKey]: nextTitle
		};
		onchange();
	}

	function toggleBoldTextarea(
		textarea: HTMLTextAreaElement,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		const res = applyBoldWrap(
			currentValue,
			textarea.selectionStart ?? currentValue.length,
			textarea.selectionEnd ?? currentValue.length
		);
		applyValue(res.nextValue);
		onchange();
		requestAnimationFrame(() => {
			textarea.focus();
			textarea.setSelectionRange(res.selStart, res.selEnd);
		});
	}

	function handleBoldKeydown(
		e: KeyboardEvent,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
			e.preventDefault();
			toggleBoldTextarea(e.currentTarget as HTMLTextAreaElement, currentValue, applyValue);
		}
	}

	function triggerBoldFromButton(
		btn: HTMLElement,
		currentValue: string,
		applyValue: (next: string) => void
	) {
		const ta = btn.closest('[data-modal-bold-group]')?.querySelector('textarea');
		if (ta) toggleBoldTextarea(ta, currentValue, applyValue);
	}

	function entryListRef(): ResumeEntry[] {
		if (isEntryBuiltin && sectionKey) {
			return snapshot.content[sectionKey as EntrySection];
		}
		return customSec?.entries ?? [];
	}

	function setEntryList(next: ResumeEntry[]) {
		if (isEntryBuiltin && sectionKey) {
			snapshot.content[sectionKey as EntrySection] = next;
		} else if (customSec) {
			customSec.entries = next;
		}
		onchange();
	}

	function addEntry() {
		setEntryList([
			...entryListRef(),
			{
				id: crypto.randomUUID().slice(0, 8),
				title: '',
				subtitle: '',
				dates: '',
				url: '',
				bullets: ['']
			}
		]);
	}

	function duplicateEntry(idx: number) {
		const list = [...entryListRef()];
		const cur = list[idx];
		if (!cur) return;
		list.splice(idx + 1, 0, {
			...cur,
			id: crypto.randomUUID().slice(0, 8),
			bullets: [...cur.bullets]
		});
		setEntryList(list);
	}

	function removeEntry(idx: number) {
		setEntryList(entryListRef().filter((_, i) => i !== idx));
	}

	function moveEntry(idx: number, dir: -1 | 1) {
		const list = [...entryListRef()];
		const target = idx + dir;
		if (target < 0 || target >= list.length) return;
		[list[idx], list[target]] = [list[target], list[idx]];
		setEntryList(list);
	}

	function addBullet(idx: number) {
		const list = [...entryListRef()];
		list[idx].bullets = [...list[idx].bullets, ''];
		setEntryList(list);
	}

	function removeBullet(entryIdx: number, bulletIdx: number) {
		const list = [...entryListRef()];
		list[entryIdx].bullets = list[entryIdx].bullets.filter((_, i) => i !== bulletIdx);
		setEntryList(list);
	}

	function setCustomFormat(nextLayout: string) {
		if (!customSec) return;
		if (nextLayout === 'entries' || nextLayout === 'list' || nextLayout === 'text') {
			customSec.layout = nextLayout;
			onchange();
		}
	}

	function toggleQuickText() {
		const next = !rawMode;
		const list = entryListRef();
		if (next) {
			rawDraft = entriesToText(list);
		} else {
			setEntryList(
				parseEntriesText(
					rawDraft,
					list.map((e) => e.id)
				)
			);
		}
		rawMode = next;
	}
</script>

<Dialog
	bind:open
	title="Edit {headingTitle} section"
	description="Expanded editor for this resume section."
	maxWidth="md:max-w-3xl"
>
	{#if sectionKey}
		<div class="border-b border-border bg-[var(--bg-subtle)] px-6 py-4">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div class="min-w-0 flex-1 space-y-1">
					<span class="block text-[10px] font-bold tracking-[0.07em] text-primary uppercase">
						Expanded Editor
					</span>
					<Input
						value={headingTitle}
						oninput={(e: Event) => updateHeading((e.currentTarget as HTMLInputElement).value)}
						aria-label="Section heading"
						class="h-9 max-w-md border-border bg-card font-serif text-2xl font-normal"
					/>
				</div>

				{#if customSec}
					<div class="space-y-1">
						<span
							class="block text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
						>
							Format
						</span>
						<Select
							value={customSec.layout}
							options={[
								{ value: 'entries', label: LAYOUT_LABELS.entries },
								{ value: 'list', label: LAYOUT_LABELS.list },
								{ value: 'text', label: LAYOUT_LABELS.text }
							]}
							onValueChange={(v: string) => setCustomFormat(v)}
							ariaLabel="Section format"
							size="sm"
							class="h-8 w-[155px] text-xs"
						/>
					</div>
				{/if}
			</div>
		</div>

		<div class="space-y-4 py-1">
			{#if sectionKey === 'summary' || sectionKey === 'skills'}
				<div class="space-y-2.5" data-modal-bold-group>
					<div class="flex items-center justify-between">
						<span class="text-xs text-muted-foreground">
							Highlight text and click Bold to emphasize key phrases.
						</span>
						<Button
							type="button"
							variant="secondary"
							size="sm"
							onclick={(e: MouseEvent) =>
								triggerBoldFromButton(
									e.currentTarget as HTMLElement,
									snapshot.content[sectionKey],
									(next) => {
										snapshot.content[sectionKey] = next;
									}
								)
							}
							class="gap-1 bg-[var(--bg-raised)]"
						>
							<BoldIcon class="size-3" />
							Bold
						</Button>
					</div>
					<Textarea
						rows={10}
						bind:value={snapshot.content[sectionKey]}
						oninput={onchange}
						onkeydown={(e: KeyboardEvent) =>
							handleBoldKeydown(e, snapshot.content[sectionKey], (next) => {
								snapshot.content[sectionKey] = next;
							})
						}
						placeholder={
							sectionKey === 'summary'
								? 'Write your summary clearly here...'
								: 'Group skills by line (for example, Languages: English, Spanish)'
						}
						class="min-h-[240px] bg-[var(--bg-subtle)]/60 text-sm leading-relaxed focus:bg-card"
					/>
				</div>
			{:else if isEntryBuiltin || customSec?.layout === 'entries'}
				<div class="flex items-center justify-between border-b border-border pb-3">
					<span class="text-xs text-muted-foreground">
						Add detailed roles, milestones, or accomplishments with bold highlights.
					</span>
					<div class="flex items-center gap-2">
						<Button
							type="button"
							variant="secondary"
							size="sm"
							onclick={toggleQuickText}
							class="bg-[var(--bg-raised)]"
						>
							{rawMode ? 'Cards' : 'Quick Edit'}
						</Button>
						{#if !rawMode}
							<Button type="button" size="sm" onclick={addEntry} class="gap-1">
								<PlusIcon class="size-3" />
								Add Entry
							</Button>
						{/if}
					</div>
				</div>

				{#if rawMode}
					<Textarea
						rows={12}
						bind:value={rawDraft}
						oninput={() =>
							setEntryList(
								parseEntriesText(
									rawDraft,
									entryListRef().map((e) => e.id)
								)
							)
						}
						placeholder="Title | Company | 2023 – Present&#10;- Accomplishment"
						class="min-h-[280px] bg-[var(--bg-subtle)]/60 text-sm leading-relaxed focus:bg-card"
					/>
				{:else if entryListRef().length === 0}
					<div class="border border-dashed border-border bg-[var(--bg-subtle)]/70 p-8 text-center">
						<p class="text-sm text-muted-foreground">No items added yet.</p>
						<Button
							type="button"
							variant="secondary"
							size="sm"
							onclick={addEntry}
							class="mt-3 gap-1.5 bg-card"
						>
							<PlusIcon class="size-3.5" />
							Add First Item
						</Button>
					</div>
				{:else}
					<div class="space-y-4">
						{#each entryListRef() as entry, idx (entry.id)}
							<div
								class="space-y-3 border border-l-2 border-border border-l-primary bg-[var(--bg-raised)] p-4"
							>
								<div class="flex items-center justify-between">
									<span class="bg-secondary px-2 py-0.5 text-[11px] font-semibold tabular-nums">
										#{idx + 1}
									</span>
									<div class="flex items-center gap-1">
										<Button
											type="button"
											variant="ghost"
											size="sm"
											disabled={idx === 0}
											onclick={() => moveEntry(idx, -1)}
											aria-label="Move up"
										>
											<ArrowUpIcon class="size-3.5" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											disabled={idx === entryListRef().length - 1}
											onclick={() => moveEntry(idx, 1)}
											aria-label="Move down"
										>
											<ArrowDownIcon class="size-3.5" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onclick={() => duplicateEntry(idx)}
											aria-label="Duplicate"
										>
											<CopyIcon class="size-3.5" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="sm"
											onclick={() => removeEntry(idx)}
											aria-label="Delete"
											class="text-muted-foreground hover:text-[var(--status-critical-fg)]"
										>
											<Trash2Icon class="size-3.5" />
										</Button>
									</div>
								</div>

								<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.3fr_1fr_0.75fr]">
									<Input
										bind:value={entry.title}
										oninput={onchange}
										placeholder="Title or Role"
										class="h-9 bg-card text-sm font-medium"
									/>
									<Input
										bind:value={entry.subtitle}
										oninput={onchange}
										placeholder="Company or Organization"
										class="h-9 bg-card text-sm"
									/>
									<Input
										bind:value={entry.dates}
										oninput={onchange}
										placeholder="Dates"
										class="h-9 bg-card text-sm"
									/>
								</div>
								{#if
									sectionKey === 'experience' ||
									sectionKey === 'projects' ||
									customSec?.layout === 'entries'
								}
									<div class="relative">
										<Link2Icon
											class="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
											aria-hidden="true"
										/>
										<Input
											type="url"
											bind:value={entry.url}
											oninput={onchange}
											placeholder={
												sectionKey === 'projects'
													? 'Project or repository link (optional)'
													: 'Website or reference link (optional)'
											}
											aria-label="Entry {idx + 1} link (optional)"
											class="h-9 bg-card pl-8.5 text-sm"
										/>
									</div>
								{/if}

								<div class="space-y-2 pt-1">
									{#each entry.bullets.map((_, bIndex) => bIndex) as bIdx (`m-${entry.id}-${bIdx}`)}
										<div class="flex items-start gap-2" data-modal-bold-group>
											<span class="mt-2.5 text-xs text-primary/70">•</span>
											<Textarea
												rows={2}
												bind:value={entry.bullets[bIdx]}
												oninput={onchange}
												onkeydown={(e: KeyboardEvent) =>
													handleBoldKeydown(e, entry.bullets[bIdx] ?? '', (next) => {
														entry.bullets[bIdx] = next;
													})
												}
												placeholder="Write an achievement or highlight..."
												aria-label="Bullet {bIdx + 1} of entry {idx + 1}"
												class="flex-1 bg-card text-xs leading-relaxed"
											/>
											<div class="flex shrink-0 items-center gap-0.5 pt-1">
												<Button
													type="button"
													variant="ghost"
													size="sm"
													title="Bold selected text"
													aria-label="Bold selected text in bullet {bIdx + 1}"
													onclick={(e: MouseEvent) =>
														triggerBoldFromButton(
															e.currentTarget as HTMLElement,
															entry.bullets[bIdx] ?? '',
															(next) => {
																entry.bullets[bIdx] = next;
															}
														)
													}
												>
													<BoldIcon class="size-3.5" />
												</Button>
												<Button
													type="button"
													variant="ghost"
													size="sm"
													title="Remove bullet"
													aria-label="Remove bullet {bIdx + 1} of entry {idx + 1}"
													onclick={() => removeBullet(idx, bIdx)}
													class="text-muted-foreground hover:text-[var(--status-critical-fg)]"
												>
													<Trash2Icon class="size-3.5" />
												</Button>
											</div>
										</div>
									{/each}
									<button
										type="button"
										onclick={() => addBullet(idx)}
										class="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-semibold text-primary hover:bg-[var(--accent-soft)]"
									>
										<PlusIcon class="size-3.5" />
										Add line
									</button>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			{:else if customSec}
				<div class="space-y-2.5" data-modal-bold-group>
					<div class="flex items-center justify-between">
						<span class="text-xs text-muted-foreground">
							{customSec.layout === 'list'
								? 'Write one item per line. Highlight words and click Bold to emphasize.'
								: 'Write freely. Highlight words and click Bold to emphasize.'}
						</span>
						<Button
							type="button"
							variant="secondary"
							size="sm"
							onclick={(e: MouseEvent) =>
								triggerBoldFromButton(e.currentTarget as HTMLElement, customSec.text, (next) => {
									customSec.text = next;
								})
							}
							class="gap-1 bg-[var(--bg-raised)]"
						>
							<BoldIcon class="size-3" />
							Bold
						</Button>
					</div>
					<Textarea
						rows={10}
						bind:value={customSec.text}
						oninput={onchange}
						onkeydown={(e: KeyboardEvent) =>
							handleBoldKeydown(e, customSec.text, (next) => {
								customSec.text = next;
							})
						}
						placeholder={
							customSec.layout === 'list'
								? 'Write one item per line...'
								: 'Write section text here...'
						}
						class="min-h-[240px] bg-[var(--bg-subtle)]/60 text-sm leading-relaxed focus:bg-card"
					/>
				</div>
			{/if}
		</div>

		<div
			class="flex items-center justify-between border-t border-border bg-[var(--bg-raised)] px-6 py-3"
		>
			<span class="text-xs text-muted-foreground">Changes apply live to your resume.</span>
			<Button type="button" onclick={() => (open = false)} class="gap-1.5">
				<CheckIcon class="size-3.5" />
				Done Writing
			</Button>
		</div>
	{/if}
</Dialog>
