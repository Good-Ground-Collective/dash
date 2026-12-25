<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';

  let {
    label,
    confirmLabel,
    taskId = null,
  }: {
    label: string;
    confirmLabel: string;
    /** The mission chat's task, or `null` to stop the mission that reports over the objective. */
    taskId?: string | null;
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

<details bind:this={confirmation}>
  <summary class="auth-button quiet small">{label}</summary>
  <form class="confirm" method="POST" action="?/stopMission" use:enhance>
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
</style>
