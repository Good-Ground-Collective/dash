<script lang="ts">
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { NeedsYouSpriteState } from '#lib/needs-you/needs-you-sprite-state.ts';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';

  let { item, size = 32 }: { item: NeedsYouItem; size?: number } = $props();
</script>

{#if NeedsYouItemKinds.agent(item) && item.where !== null}
  <AgentSprite
    name={item.where.reporterName}
    harness={item.where.harness}
    hue={item.where.hue}
    state={NeedsYouSpriteState.of(item)}
    {size}
  />
{:else if item.kind === 'jira_due_issue'}
  <svg
    class="jira-mark"
    width={size}
    height={size}
    viewBox="0 0 32 32"
    aria-hidden="true"
    focusable="false"
  >
    <rect class="tile" x="0.5" y="0.5" width="31" height="31" rx="8" />
    <path
      class="ticket"
      d="M8 11.5a1.5 1.5 0 0 1 1.5-1.5h13a1.5 1.5 0 0 1 1.5 1.5v2a2.5 2.5 0 0 0 0 5v2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 8 20.5v-2a2.5 2.5 0 0 0 0-5Z"
    />
    <path class="rule" d="M13.5 13.5v5" />
  </svg>
{:else if item.kind === 'major_break'}
  <svg
    class="break-mark"
    width={size}
    height={size}
    viewBox="0 0 32 32"
    aria-hidden="true"
    focusable="false"
  >
    <rect class="tile" x="0.5" y="0.5" width="31" height="31" rx="8" />
    <path class="alert" d="M16 8.5 24.5 23h-17Z" />
    <path class="mark" d="M16 14v4.5M16 20.75v.01" />
  </svg>
{:else if item.kind === 'mention'}
  <svg
    class="mention-mark"
    width={size}
    height={size}
    viewBox="0 0 32 32"
    aria-hidden="true"
    focusable="false"
  >
    <rect class="tile" x="0.5" y="0.5" width="31" height="31" rx="8" />
    <path
      class="bubble"
      d="M9.5 10h13a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H17l-3.5 3v-3h-4A1.5 1.5 0 0 1 8 18.5v-7A1.5 1.5 0 0 1 9.5 10Z"
    />
    <path class="rule" d="M13 15.5h6M13 18h3.5" />
  </svg>
{:else if item.kind === 'artifact_to_look_at'}
  <span
    class="thumbnail"
    data-part="artifact-card-thumbnail"
    style:width="{size}px"
    style:height="{size}px"
    aria-hidden="true"
  >
    {#if item.thumbnailUrl !== null}
      <img src={item.thumbnailUrl} alt="" loading="lazy" decoding="async" />
    {/if}
  </span>
{:else}
  <span
    class="sprite-slot"
    style:width="{size}px"
    style:height="{size}px"
    aria-hidden="true"
  ></span>
{/if}

<style>
  .sprite-slot,
  .thumbnail,
  .jira-mark,
  .break-mark,
  .mention-mark {
    flex: none;
  }

  .thumbnail {
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--faint);
  }

  .thumbnail img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }

  .tile {
    fill: var(--faint);
    stroke: var(--line);
  }

  .ticket {
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }

  .bubble {
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }

  .alert {
    fill: none;
    stroke: var(--warn);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }

  .mark {
    fill: none;
    stroke: var(--warn);
    stroke-width: 1.75;
    stroke-linecap: round;
  }

  .rule {
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
</style>
