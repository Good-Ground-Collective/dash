<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import BenchAssignmentRow from '#lib/agent-profiles-ui/BenchAssignmentRow.svelte';
  import SandboxedBenchRow from '#lib/agent-profiles-ui/SandboxedBenchRow.svelte';
  import type { BenchChoice } from '#lib/agent-profiles/agent-profile-view.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';

  let {
    benches,
    message,
  }: {
    /** `null` when Mission Control couldn't list the owner's benches. */
    benches: BenchChoice[] | null;
    message: string | null;
  } = $props();

  const saving = new PendingSaveSvelte();
</script>

<AgentPanel label="Benches" title="Benches">
  {#if benches === null}
    <p class="muted">Mission Control didn’t send your benches.</p>
  {/if}
  <ul>
    {#each benches ?? [] as bench (bench.id)}
      <BenchAssignmentRow {bench} busy={saving.busy} submit={saving.submit} />
    {/each}
    <SandboxedBenchRow />
  </ul>
  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {/if}
</AgentPanel>

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul :global(li + li) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
