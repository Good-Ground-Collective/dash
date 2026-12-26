<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { MissionCover } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import { ObjectivePageRefresh } from '#lib/objectives/detail/objective-page-refresh.ts';
  import { MissionCoverWording } from '#lib/objectives/mission/covered/mission-cover-wording.ts';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import SolidIcon from '#lib/objectives-ui/SolidIcon.svelte';

  let {
    label,
    confirmLabel,
    taskId = null,
    inHeader = false,
    coveredBy = null,
  }: {
    label: string;
    confirmLabel: string;
    /** The mission chat's task, or `null` to stop the mission that reports over the objective. */
    taskId?: string | null;
    /** In the page header the trigger shows its icon and the confirmation floats under it. */
    inHeader?: boolean;
    /** The initiative whose whole mission this stops, from an epic’s page. */
    coveredBy?: MissionCover | null;
  } = $props();

  let confirmation = $state<HTMLDetailsElement>();
  let scripted = $state(false);

  $effect(() => {
    scripted = true;
  });

  function cancel(): void {
    if (confirmation !== undefined) confirmation.open = false;
  }
</script>

<details bind:this={confirmation} class:floating={inHeader}>
  <summary
    class="auth-button quiet small"
    aria-label={inHeader ? label : undefined}
  >
    {#if inHeader}
      <SolidIcon name="stop" />
      <span class="label">{label}</span>
    {:else}
      {label}
    {/if}
  </summary>
  <form
    class="confirm"
    method="POST"
    action={ObjectiveTabs.action({ url: page.url, name: 'stopMission' })}
    use:enhance={ObjectivePageRefresh.submitted}
  >
    {#if taskId !== null}
      <input type="hidden" name="taskId" value={taskId} />
    {/if}
    {#if coveredBy !== null}
      <p class="warning">{MissionCoverWording.stopWarning(coveredBy.title)}</p>
    {/if}
    <button type="submit" class="auth-button quiet small">
      {confirmLabel}
    </button>
    {#if scripted}
      <button type="button" class="auth-button quiet small" onclick={cancel}>
        Cancel
      </button>
    {/if}
  </form>
</details>

<style>
  details[open] {
    display: contents;
  }

  summary {
    list-style: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  .confirm {
    display: flex;
    flex: 1 1 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 0;
  }

  .warning {
    flex: 1 1 100%;
    margin: 0;
    min-width: 0;
    font-size: var(--font-size-sm);
    text-align: right;
    overflow-wrap: anywhere;
  }

  .floating,
  .floating[open] {
    display: block;
    position: relative;
  }

  .floating summary {
    min-width: var(--touch-target);
  }

  .floating .confirm {
    position: absolute;
    top: calc(100% + var(--space-1));
    right: 0;
    z-index: var(--z-popover);
    width: max-content;
    max-width: min(20rem, calc(100vw - 2 * var(--space-4)));
    padding: var(--space-2);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-float);
  }

  @media (width < 40rem) {
    .floating .label {
      display: none;
    }
  }
</style>
