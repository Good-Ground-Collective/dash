<script lang="ts">
  import { AgentUsageWording } from '#lib/agents/agent-usage-wording.ts';
  import type { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
  import { LocalNetworkWording } from '#lib/tasks/local-network-wording.ts';
  import CharacterAvatar from '#lib/theme-ui/CharacterAvatar.svelte';

  /** Who runs the mission, on which bench, what it has cost and whose reviews it trusts. */
  let { facts }: { facts: MissionChatFacts } = $props();
</script>

<dl data-part="mission-run-facts">
  <div class="fact" data-part="mission-fact-agent">
    <dt>Agent</dt>
    <dd class="agent">
      {#if facts.agent?.name}
        <CharacterAvatar
          name={facts.agent.name}
          hue={facts.agent.hue}
          size="sm"
        />
        <span>{facts.agent.name}</span>
      {:else}
        —
      {/if}
    </dd>
  </div>
  <div class="fact" data-part="mission-fact-bench">
    <dt>Bench</dt>
    <dd>{facts.bench?.name ?? '—'}</dd>
  </div>
  {#if facts.localNetwork}
    <div class="fact" data-part="mission-fact-network">
      <dt>{LocalNetworkWording.FACT}</dt>
      <dd>{LocalNetworkWording.LABEL}</dd>
    </div>
  {/if}
  <div class="fact" data-part="mission-fact-spend">
    <dt>Spend</dt>
    <dd>
      {facts.spendUsd === null ? '—' : AgentUsageWording.cost(facts.spendUsd)}
    </dd>
  </div>
  <div class="fact" data-part="mission-fact-reviewers">
    <dt>Reviewers</dt>
    {#each facts.reviewers as login (login)}
      <dd class="reviewer">{login}</dd>
    {:else}
      <dd>—</dd>
    {/each}
  </div>
</dl>

<style>
  dl {
    display: grid;
    margin: 0;
    padding: var(--space-2) var(--space-4);
    font-size: var(--font-size-sm);
  }

  .fact {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    align-items: center;
    gap: var(--space-1) var(--space-3);
    padding-block: var(--space-2);
  }

  .fact + .fact {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  dt {
    grid-column: 1;
    color: var(--ink-muted);
  }

  dd {
    grid-column: 2;
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  dt + dd {
    grid-row: 1;
  }

  .agent {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
</style>
