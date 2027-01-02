<script lang="ts">
	import { enhance } from '$app/forms';
	import { Lock, ShieldCheck } from '@lucide/svelte';
	import { BrandMark, Button, Input } from '#lib/components/ui';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	let passcode = $state('');
	let submitting = $state(false);
</script>

<svelte:head>
	<title>Sign in — Proofline</title>
</svelte:head>

<div
	class="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[var(--bg-canvas)] px-4 py-12"
>
	<span
		aria-hidden="true"
		class="pointer-events-none absolute -right-8 -bottom-28 font-display text-[420px] leading-none font-semibold text-[var(--text-primary)] opacity-[0.05] select-none"
	>
		P
	</span>
	<div
		class="relative w-full max-w-[390px] rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-raised)] p-6 shadow-[var(--shadow-md)] sm:p-7"
	>
		<div class="flex items-center gap-3">
			<span
				class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-[var(--brand)] text-[var(--brand-fg)] shadow-[var(--shadow-sm)]"
			>
				<BrandMark class="size-5" />
			</span>
			<div>
				<h1
					class="font-display text-[23px] leading-none font-semibold tracking-tight text-[var(--text-primary)]"
				>
					Proofline
				</h1>
				<p class="text-[12px] text-[var(--text-muted)]">Private single-owner workspace</p>
			</div>
		</div>

		<div
			class="mt-5 flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2.5 text-[12.5px] text-[var(--text-secondary)]"
		>
			<ShieldCheck class="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
			<p class="leading-relaxed">
				Public sign-up is disabled. Sessions are server-verified and restricted strictly to the
				allowlisted owner.
			</p>
		</div>

		{#if form?.error || data.oauthError}
			<div
				role="alert"
				class="mt-4 rounded-[var(--radius-control)] border border-[var(--status-critical-border)] bg-[var(--status-critical-bg)] px-3 py-2 text-[12.5px] text-[var(--status-critical-fg)]"
			>
				{form?.error ?? data.oauthError}
			</div>
		{/if}

		{#if data.oauthProvider}
			<a
				href="/login/oauth?next={encodeURIComponent(data.redirectTo)}"
				class="mt-5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-raised)] px-3.5 text-[13.5px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-hover)] md:h-9"
			>
				<ShieldCheck class="size-4 text-[var(--accent)]" aria-hidden="true" />
				<span>Continue with {data.oauthProvider.toUpperCase()} OAuth</span>
			</a>
		{/if}

		{#if data.localLoginEnabled}
			{#if data.oauthProvider}
				<div
					class="my-5 flex items-center gap-3 text-[11px] font-medium tracking-wider text-[var(--text-muted)] uppercase before:h-px before:flex-1 before:bg-[var(--border-hairline)] after:h-px after:flex-1 after:bg-[var(--border-hairline)]"
				>
					<span>or owner passcode</span>
				</div>
			{/if}

			<form
				method="POST"
				action="?/localLogin"
				{@attach enhance(() => {
					submitting = true;
					return async ({ update }) => {
						submitting = false;
						await update();
					};
				})}
				class={data.oauthProvider ? 'space-y-4' : 'mt-5 space-y-4'}
			>
				<input type="hidden" name="redirectTo" value={data.redirectTo} />
				<div>
					<label
						for="owner-passcode"
						class="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]"
					>
						Owner passcode
					</label>
					<Input
						id="owner-passcode"
						name="passcode"
						type="password"
						size="lg"
						mono
						required
						autocomplete="current-password"
						placeholder="Enter workspace passcode"
						bind:value={passcode}
					>
						{#snippet leadingIcon()}
							<Lock class="size-4" />
						{/snippet}
					</Input>
				</div>

				<Button type="submit" variant="primary" size="lg" pending={submitting} class="w-full">
					Sign in to Proofline
				</Button>
			</form>
		{/if}

		{#if !data.oauthProvider && !data.localLoginEnabled}
			<p class="mt-5 text-[13px] text-[var(--status-critical-fg)]">
				No authentication provider is configured. Set OAuth credentials or enable local login in
				server environment variables.
			</p>
		{/if}
	</div>
</div>
