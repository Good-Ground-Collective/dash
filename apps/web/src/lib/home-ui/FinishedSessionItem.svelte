<script lang="ts">
  import { AgentSpriteState } from '#lib/agents/agent-sprite-state.ts';
  import { AgentWording } from '#lib/agents/agent-wording.ts';
  import type { FinishedSessionRow } from '#lib/home/since-yesterday-group.ts';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';

  let { row }: { row: FinishedSessionRow } = $props();

  let session = $derived(row.session);
</script>

<li data-session-key={row.id}>
  <a class="row" href={row.href}>
    <AgentSprite
      name={session.reporterName}
      harness={session.harness}
      hue={session.hue}
      state={AgentSpriteState.ofSession(session)}
    />
    <span class="identity">
      <span class="name">{session.reporterName}</span>
      <span class="kind">{AgentWording.harnessLabel(session.harness)}</span>
    </span>
    {#if row.duration !== null}
      <span class="duration">{row.duration}</span>
    {/if}
  </a>
</li>

<style>
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: var(--space-3);
    align-items: center;
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    color: inherit;
    text-decoration: none;
  }

  .row:hover {
    background: var(--faint);
  }

  .identity {
    display: grid;
    min-width: 0;
  }

  .name {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .kind {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .duration {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }
</style>
