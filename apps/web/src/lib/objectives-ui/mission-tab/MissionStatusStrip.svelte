<script lang="ts">
  import { MissionActivityWording } from '#lib/objectives/mission/chat/mission-activity-wording.ts';
  import type { MissionActivityState } from '#lib/objectives/mission/chat/mission-activity.ts';
  import type { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
  import CharacterAvatar from '#lib/theme-ui/CharacterAvatar.svelte';

  /** Who runs the mission and what they are doing now, on one line above the chat. */
  let {
    facts,
    activity,
  }: {
    facts: MissionChatFacts;
    activity: MissionActivityState | null;
  } = $props();
</script>

<div class="strip" data-part="mission-strip">
  <span class="agent" data-part="mission-strip-agent">
    {#if facts.agent?.name}
      <CharacterAvatar
        name={facts.agent.name}
        hue={facts.agent.hue}
        size="sm"
      />
      <span class="name">{facts.agent.name}</span>
    {:else}
      —
    {/if}
  </span>
  <span
    class="doing"
    data-part="mission-strip-doing"
    data-activity={activity?.kind}
  >
    {activity === null ? '—' : MissionActivityWording.label(activity)}
  </span>
  <span class="fact bench" data-part="mission-strip-bench">
    <span class="visually-hidden">Bench</span>
    {facts.bench?.name ?? '—'}
  </span>
  <span class="fact" data-part="mission-strip-token">
    <span class="visually-hidden">Claude token</span>
    {facts.token?.label ?? '—'}
  </span>
</div>

<style>
  .strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
    padding: var(--space-2) var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .agent {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .doing {
    min-width: 0;
    font-family: var(--font-mono);
  }

  .fact {
    min-width: 0;
    color: var(--ink-muted);
  }

  .bench {
    margin-left: auto;
  }
</style>
