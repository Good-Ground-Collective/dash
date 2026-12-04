<script lang="ts">
  import type { NeedsYouCandidate } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
  import { DiagnosticsWording } from '#lib/needs-you-diagnostics/diagnostics-wording.ts';

  let { candidate }: { candidate: NeedsYouCandidate } = $props();

  const externalLabel = $derived(DiagnosticsWording.externalLink(candidate));
</script>

<li class="candidate" data-outcome={candidate.outcome}>
  <p class="line">
    <span class="outcome">{DiagnosticsWording.outcomeLabel(candidate)}</span>
    <span class="source">{DiagnosticsWording.sourceLabel(candidate)}</span>
    <time class="when" datetime={candidate.decidedAt.toISOString()}>
      {DiagnosticsWording.decided(candidate)}
    </time>
  </p>
  <p class="subject">{candidate.subject}</p>
  <p class="reason">{candidate.reason.text}</p>

  {#if candidate.source === 'mention'}
    <p class="muted small">{DiagnosticsWording.mentionDetail(candidate)}</p>
  {:else if candidate.source === 'agent_question' && candidate.agent !== null}
    <p class="muted small">
      {candidate.agent.reporterName} · {candidate.agent.harness}
    </p>
  {/if}

  {#if (candidate.url !== null && externalLabel !== null) || candidate.source === 'mention'}
    <p class="actions">
      {#if candidate.url !== null && externalLabel !== null}
        <a
          class="open"
          href={candidate.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {externalLabel}
        </a>
      {/if}
      {#if candidate.source === 'mention'}
        <a class="open" href={candidate.settingsHref}>Filtered mentions</a>
      {/if}
    </p>
  {/if}
</li>

<style>
  .candidate {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-3) 0;
  }

  .candidate:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }

  .outcome {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .candidate[data-outcome='raised'] .outcome {
    background: var(--warn-surface);
    color: var(--warn);
  }

  .source,
  .when,
  .small {
    font-size: var(--font-size-xs);
  }

  .source {
    font-weight: var(--font-weight-medium);
  }

  .when,
  .muted {
    color: var(--ink-muted);
  }

  .subject,
  .reason,
  .muted {
    overflow-wrap: anywhere;
  }

  .subject {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .reason {
    font-size: var(--font-size-sm);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .open {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }
</style>
