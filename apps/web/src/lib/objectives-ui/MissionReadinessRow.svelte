<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { MissionReadinessCheck } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import {
    MissionStartWording,
    type ReadinessFix,
  } from '#lib/objectives/mission-start/mission-start-wording.ts';

  let {
    check,
    fix,
    timeZone,
  }: {
    check: MissionReadinessCheck;
    fix: ReadinessFix;
    timeZone: string | undefined;
  } = $props();

  const pill = $derived(MissionStartWording.pill(check.status));
</script>

<li data-check={check.id} data-status={check.status}>
  <span class="text">{MissionStartWording.checkText(check, timeZone)}</span>
  <div class="actions">
    <AgentTonePill label={pill.label} tone={pill.tone} />
    {#if check.status === 'fail'}
      <a
        class="auth-button quiet small"
        href={fix.href}
        target={fix.external ? '_blank' : undefined}
        rel={fix.external ? 'noreferrer' : undefined}
      >
        {fix.label}
      </a>
    {/if}
  </div>
</li>

<style>
  li {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .text {
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  a {
    text-decoration: none;
  }
</style>
