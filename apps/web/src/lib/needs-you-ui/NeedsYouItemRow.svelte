<script lang="ts">
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { NeedsYouLink } from '#lib/needs-you/needs-you-link.ts';
  import { NeedsYouSpriteState } from '#lib/needs-you/needs-you-sprite-state.ts';
  import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';
  import { SessionSummary } from '#lib/summaries/session-summary.ts';
  import { getSummaryPreference } from '#lib/summaries/summary-preference.ts';

  let {
    item,
    now,
    where,
  }: { item: NeedsYouItem; now: Date; where: string | null } = $props();

  let waiting = $derived.by(() => {
    void now;
    return RelativeTime.since(item.openedAt);
  });
  const spriteSize = 32;
  const preference = getSummaryPreference();

  let said = $derived(
    item.kind === 'orphaned_objective' || item.sessionSummary === null
      ? null
      : SessionSummary.shown({
          summary: item.sessionSummary.text,
          shortSummary: item.sessionSummary.shortText,
          enabled: preference.enabled,
        }),
  );
  let options = $derived(
    item.kind === 'orphaned_objective' ? [] : (item.question?.options ?? []),
  );
</script>

<li class="item">
  {#if item.kind !== 'orphaned_objective' && item.where !== null}
    <AgentSprite
      name={item.where.reporterName}
      harness={item.where.harness}
      hue={item.where.hue}
      state={NeedsYouSpriteState.of(item)}
      size={spriteSize}
    />
  {:else}
    <span
      class="sprite-slot"
      style:width="{spriteSize}px"
      style:height="{spriteSize}px"
      aria-hidden="true"
    ></span>
  {/if}
  <span class="pill">{NeedsYouWording.pill(item)}</span>
  <div class="body">
    <p class="headline">{NeedsYouWording.headline(item)}</p>
    {#if said !== null}
      <p class="said">{said}</p>
    {/if}
    {#if options.length > 0}
      <ul class="options" aria-label="Options">
        {#each options as option, index (index)}
          <li class="option">{option.label}</li>
        {/each}
      </ul>
    {/if}
    <p class="meta">
      {#if item.kind !== 'orphaned_objective'}
        <span class="agent">{NeedsYouWording.agent(item)}</span>
        <span aria-hidden="true">·</span>
        <span>{NeedsYouWording.place(where)}</span>
        <span aria-hidden="true">·</span>
      {/if}
      <time datetime={item.openedAt.toISOString()}>{waiting}</time>
    </p>
    <a class="session-link" href={NeedsYouLink.href(item)}>
      {NeedsYouLink.label(item)}
    </a>
  </div>
</li>

<style>
  .item {
    display: flex;
    gap: var(--space-3);
    align-items: flex-start;
    padding: var(--space-3) 0;
  }

  .item:not(:first-child) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .sprite-slot {
    flex: none;
  }

  .pill {
    flex: none;
    margin-top: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .body {
    flex: 1 1 auto;
    min-width: 0;
  }

  .headline {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .said {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: var(--space-1) 0 0;
    padding: 0;
    list-style: none;
  }

  .option {
    padding: var(--space-1) var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    overflow-wrap: anywhere;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-1);
    margin-top: var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .session-link {
    display: inline-block;
    margin-top: var(--space-1);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .agent {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }
</style>
