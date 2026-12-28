<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import SwitchButton from '#lib/presence-ui/SwitchButton.svelte';
  import type { MissionReadinessCheck } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import {
    MissionStartWording,
    type ReadinessFix,
  } from '#lib/objectives/mission-start/mission-start-wording.ts';

  let {
    check,
    fix,
    timeZone,
    host,
  }: {
    check: MissionReadinessCheck;
    fix: ReadinessFix;
    timeZone: string | undefined;
    /** The person's agreement to a host run, and whether readiness is being asked again. */
    host: {
      confirmed: boolean;
      checking: boolean;
      confirm: (confirmed: boolean) => void;
    };
  } = $props();

  const pill = $derived(MissionStartWording.pill(check.status));
  const marked = $derived(check.id === 'host' && check.status !== 'pass');
  const confirmable = $derived(marked && check.status === 'warn');
  const textId = $derived(`readiness-${check.id}-detail`);
  const switchId = $derived(`readiness-${check.id}-switch`);
</script>

<li data-check={check.id} data-status={check.status}>
  <span class="text" id={textId}>
    {MissionStartWording.checkText(check, timeZone)}
  </span>
  <div class="actions">
    <div class="pills">
      {#if marked}
        <AgentTonePill
          label={MissionStartWording.HOST_PILL}
          tone={confirmable ? 'warn' : 'muted'}
        />
      {/if}
      {#if !confirmable}
        <AgentTonePill label={pill.label} tone={pill.tone} />
      {/if}
    </div>
    {#if check.status === 'fail'}
      <a
        class="auth-button quiet small"
        href={fix.href}
        target={fix.external ? '_blank' : undefined}
        rel={fix.external ? 'noreferrer' : undefined}
      >
        {fix.label}
      </a>
    {:else if confirmable}
      <div class="confirm">
        <label for={switchId}>{MissionStartWording.HOST_SWITCH}</label>
        <SwitchButton
          id={switchId}
          type="button"
          on={host.confirmed}
          aria-label={MissionStartWording.HOST_SWITCH_NAME}
          aria-describedby={textId}
          aria-disabled={host.checking}
          onclick={() => host.confirm(!host.confirmed)}
        />
      </div>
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

  .pills {
    display: flex;
    gap: var(--space-2);
  }

  .confirm {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
  }

  label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  a {
    text-decoration: none;
  }
</style>
