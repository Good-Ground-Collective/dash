<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import BenchReadiness from '#lib/tasks-ui/BenchReadiness.svelte';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

  let {
    choices,
    message,
    saved,
  }: {
    choices: TaskBenchChoices;
    /** Why the last save was refused, or `null`. */
    message: string | null;
    /** Whether the last save went through. */
    saved: boolean;
  } = $props();

  const current = $derived(choices.defaultBenchId ?? '');
  /** Whether the selection moved since the last result, which makes that result stale. */
  let changed = $state(false);

  const submitted: SubmitFunction =
    () =>
    async ({ update }) => {
      await update({ reset: false });
      changed = false;
    };
</script>

<form
  class="auth-form"
  method="POST"
  action="?/save"
  use:enhance={submitted}
  onchange={() => {
    changed = true;
  }}
>
  <fieldset>
    <legend>Default bench</legend>

    <label class="choice">
      <input
        type="radio"
        name="defaultBenchId"
        value=""
        checked={current === ''}
      />
      <span class="name">None</span>
    </label>

    {#each choices.benches as bench (bench.benchId)}
      <label class="choice">
        <input
          type="radio"
          name="defaultBenchId"
          value={bench.benchId}
          checked={current === bench.benchId}
          disabled={!bench.allowed && current !== bench.benchId}
        />
        <span class="body">
          <span class="name">{bench.name}</span>
          <BenchReadiness {bench} />
        </span>
      </label>
    {/each}
  </fieldset>

  {#if !changed && message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {:else if !changed && saved}
    <p class="saved" role="status">Saved</p>
  {/if}

  <button class="auth-button" type="submit">Save</button>
</form>

<style>
  fieldset {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: var(--space-2);
    font-weight: var(--font-weight-medium);
  }

  .choice {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .choice input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    accent-color: var(--ink);
  }

  .body {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .saved {
    color: var(--ok);
    font-size: var(--font-size-sm);
  }
</style>
