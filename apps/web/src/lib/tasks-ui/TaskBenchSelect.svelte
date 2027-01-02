<script lang="ts">
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import { TaskBenchOptions } from '#lib/tasks/task-bench-options.ts';

  let {
    id,
    benches,
    picked = $bindable(''),
    hints = true,
    labelHidden = false,
    describedBy,
  }: {
    id: string;
    benches: TaskBenchChoices | null;
    /** The bench chosen now, `''` while none is. The box that owns the choice starts it on `TaskBenchOptions.preset`. */
    picked?: string;
    /** Whether to say why the list is empty. */
    hints?: boolean;
    /** Whether the label is left to screen readers, where the surroundings already name the list. */
    labelHidden?: boolean;
    /** The id of the text that says more about the chosen bench. */
    describedBy?: string | undefined;
  } = $props();

  const options = $derived(TaskBenchOptions.of(benches));
</script>

<div class="auth-field">
  <label for={id} class:visually-hidden={labelHidden}>Bench</label>
  <select
    {id}
    name="benchId"
    aria-describedby={describedBy}
    bind:value={picked}
  >
    <option value="">Choose a bench</option>
    {#each options as option (option.benchId)}
      <option value={option.benchId} disabled={option.refusal !== null}>
        {option.label}
      </option>
    {/each}
  </select>
  {#if hints && benches === null}
    <p class="hint">
      Mission Control didn’t send your benches. A question still goes to your
      default bench.
    </p>
  {:else if hints && options.length === 0}
    <p class="hint">
      You have no benches yet. Pair one under
      <a href="/settings/service-accounts">Service accounts</a>.
    </p>
  {/if}
</div>

<style>
  select {
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
  }
</style>
