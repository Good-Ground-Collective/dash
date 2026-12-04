<script lang="ts">
  import type { NeedsYouDiagnostics } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
  import { DiagnosticsWording } from '#lib/needs-you-diagnostics/diagnostics-wording.ts';

  let { diagnostics }: { diagnostics: NeedsYouDiagnostics } = $props();

  const sources = $derived([
    { name: 'Agent questions', summary: diagnostics.summary.agentQuestions },
    { name: 'Mentions', summary: diagnostics.summary.mentions },
    { name: 'Major breaks', summary: diagnostics.summary.majorBreaks },
  ]);
</script>

<ul class="summary" aria-label="Considered and raised, by source">
  {#each sources as source (source.name)}
    <li class="source" data-empty={source.summary.considered === 0}>
      <span class="name">{source.name}</span>
      <span class="figure">
        {DiagnosticsWording.summaryReadout(source.summary)}
      </span>
    </li>
  {/each}
</ul>

<style>
  .summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    gap: var(--space-2);
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .source {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-3);
    background: var(--faint);
    border-radius: var(--radius-panel);
  }

  .name {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .figure {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .source[data-empty='true'] .figure {
    color: var(--ink-muted);
    font-weight: var(--font-weight-regular);
  }
</style>
