<script lang="ts">
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import { TaskBenchOptions } from '#lib/tasks/task-bench-options.ts';

  let {
    id,
    benches,
    preferred = null,
  }: {
    id: string;
    benches: TaskBenchChoices | null;
    /** The bench to start on when it can run tasks, before the default bench. */
    preferred?: string | null;
  } = $props();

  const options = $derived(TaskBenchOptions.of(benches));
  const preset = $derived(
    TaskBenchOptions.preset({ choices: benches, preferred }),
  );
</script>

<div class="auth-field">
  <label for={id}>Bench</label>
  <select {id} name="benchId">
    <option value="">Choose a bench</option>
    {#each options as option (option.benchId)}
      <option
        value={option.benchId}
        disabled={option.refusal !== null}
        selected={option.benchId === preset}
      >
        {option.label}
      </option>
    {/each}
  </select>
  {#if benches === null}
    <p class="hint">
      Mission Control didn’t send your benches. A question still goes to your
      default bench.
    </p>
  {:else if options.length === 0}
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
