<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import ObjectiveIcon from '#lib/objectives-ui/ObjectiveIcon.svelte';

  let {
    label,
    confirmLabel,
    taskId = null,
    inHeader = false,
  }: {
    label: string;
    confirmLabel: string;
    /** The mission chat's task, or `null` to stop the mission that reports over the objective. */
    taskId?: string | null;
    /** In the page header the trigger shows its icon and the confirmation floats under it. */
    inHeader?: boolean;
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
      <ObjectiveIcon name="stop" />
      <span class="label">{label}</span>
    {:else}
      {label}
    {/if}
  </summary>
  <form
    class="confirm"
    method="POST"
    action={ObjectiveTabs.action({ url: page.url, name: 'stopMission' })}
    use:enhance
  >
    {#if taskId !== null}
      <input type="hidden" name="taskId" value={taskId} />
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
    flex-wrap: nowrap;
    width: max-content;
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
