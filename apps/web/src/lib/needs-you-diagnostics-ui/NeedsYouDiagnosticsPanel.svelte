<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { NeedsYouDiagnosticsClient } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics.ts';
  import type { NeedsYouDiagnostics } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
  import { DiagnosticsWording } from '#lib/needs-you-diagnostics/diagnostics-wording.ts';
  import DiagnosticsCandidateRow from '#lib/needs-you-diagnostics-ui/DiagnosticsCandidateRow.svelte';
  import DiagnosticsSummary from '#lib/needs-you-diagnostics-ui/DiagnosticsSummary.svelte';
  import RetiredKindsList from '#lib/needs-you-diagnostics-ui/RetiredKindsList.svelte';

  let { client }: { client: NeedsYouDiagnosticsClient } = $props();

  let diagnostics = $state<NeedsYouDiagnostics | null>(null);
  let failed = $state(false);

  const refresh = async (): Promise<void> => {
    try {
      diagnostics = await client.read();
      failed = false;
    } catch {
      failed = true;
    }
  };

  $effect(() => {
    void refresh();
  });
</script>

<section class="panel" aria-labelledby="needs-you-diagnostics-title">
  <header>
    <h2 id="needs-you-diagnostics-title">Needs you diagnostics</h2>
    <p class="muted">
      {#if diagnostics === null}
        Everything Dash considered for Needs you, and why it was raised or not.
      {:else}
        {DiagnosticsWording.intro(diagnostics)}
      {/if}
    </p>
  </header>

  {#if failed}
    <p class="auth-error" role="alert">{DiagnosticsWording.unavailable()}</p>
  {/if}

  {#if diagnostics === null}
    {#if !failed}
      <p class="muted">Loading…</p>
    {/if}
  {:else}
    <DiagnosticsSummary {diagnostics} />

    {#if diagnostics.candidates.length === 0}
      <p class="muted">{DiagnosticsWording.emptyNotice(diagnostics)}</p>
    {:else}
      <ul class="candidates" aria-label="Candidates, newest first">
        {#each diagnostics.candidates as candidate (`${candidate.source}:${candidate.id}`)}
          <DiagnosticsCandidateRow {candidate} />
        {/each}
      </ul>
    {/if}

    <p class="muted small">
      {DiagnosticsWording.recordingNotice(
        diagnostics.majorBreakRecordingStartedAt,
      )}
    </p>
  {/if}
</section>

{#if diagnostics !== null}
  <section class="panel" aria-labelledby="needs-you-retired-title">
    <header>
      <h2 id="needs-you-retired-title">No longer in Needs you</h2>
      <p class="muted">
        These kinds are not raised any more. Each shows how many Dash read, and
        where to find them now.
      </p>
    </header>
    <RetiredKindsList
      kinds={diagnostics.retired}
      windowDays={diagnostics.windowDays}
    />
  </section>
{/if}

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .small {
    font-size: var(--font-size-xs);
  }

  .candidates {
    display: grid;
    gap: 0;
    list-style: none;
    margin: 0;
    padding: 0;
  }
</style>
