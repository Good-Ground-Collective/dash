<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import FiveHourMeter from '#lib/agent-profiles-ui/FiveHourMeter.svelte';
  import ToggleSwitch from '#lib/agent-profiles-ui/ToggleSwitch.svelte';
  import type { TokenChoice } from '#lib/agent-profiles/agent-profile-view.ts';
  import { FiveHourReading } from '#lib/agent-profiles/five-hour-reading.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let {
    token,
    now,
    timeZone,
    busy,
    submit,
  }: {
    token: TokenChoice;
    now: Date;
    timeZone: string;
    busy: boolean;
    submit: SubmitFunction;
  } = $props();

  const usage = $derived(
    token.lent ? FiveHourReading.of(token.fiveHour, now) : null,
  );
  const verb = $derived(token.pinned ? 'Unpin' : 'Pin');
</script>

<li aria-label={token.label}>
  <div class="text">
    <span class="name">{token.label}</span>
    <span class="last-four">…{token.lastFour}</span>
  </div>
  <div class="standing">
    <span>
      {#if token.broken}
        <Chip tone="p1">Broken</Chip>
      {:else if token.pinned}
        <Chip tone="neutral">Pinned</Chip>
      {/if}
    </span>
    <div class="actions">
      <ToggleSwitch
        action="?/lendToken"
        label="Lend {token.label}"
        on={token.lent}
        name="lent"
        fields={{ claudeTokenId: token.id }}
        {busy}
        {submit}
      />
      <form method="POST" action="?/pinToken" use:enhance={submit}>
        <input type="hidden" name="claudeTokenId" value={token.id} />
        <input type="hidden" name="pinned" value={String(!token.pinned)} />
        <button
          class="auth-button quiet small"
          type="submit"
          aria-label="{verb} {token.label}"
          aria-disabled={busy}
          disabled={token.broken && !token.pinned}
        >
          {verb}
        </button>
      </form>
    </div>
  </div>
  {#if usage !== null}
    <FiveHourMeter label={token.label} {usage} {timeZone} />
  {/if}
</li>

<style>
  li {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) 0;
  }

  .text {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .last-four {
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }

  .standing {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
