<script lang="ts">
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { NeedsYouLink } from '#lib/needs-you/needs-you-link.ts';
  import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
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
  const feed = getNeedsYouFeed();

  let dismissing = $state(false);
  let dismissFailed = $state(false);

  async function dismiss(): Promise<void> {
    if (item.kind !== 'stopped_responding') return;
    dismissing = true;
    dismissFailed = false;
    try {
      await feed.dismiss(item);
    } catch {
      dismissFailed = true;
    } finally {
      dismissing = false;
    }
  }

  let said = $derived(
    !NeedsYouItemKinds.agent(item) || item.sessionSummary === null
      ? null
      : SessionSummary.shown({
          summary: item.sessionSummary.text,
          shortSummary: item.sessionSummary.shortText,
          enabled: preference.enabled,
        }),
  );
  let options = $derived(
    NeedsYouItemKinds.agent(item) ? (item.question?.options ?? []) : [],
  );
  let due = $derived.by(() => {
    if (item.kind !== 'jira_due_issue') return null;
    return NeedsYouWording.due({ item, now });
  });
  let external = $derived(NeedsYouLink.external(item));
</script>

<li class="item">
  <NeedsYouItemMark {item} size={spriteSize} />
  <div class="body">
    <p class="pill-line">
      <span class="pill">{NeedsYouWording.pill(item)}</span>
    </p>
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
      {#if NeedsYouItemKinds.agent(item)}
        <span class="agent">{NeedsYouWording.agent(item)}</span>
        <span aria-hidden="true">·</span>
        <span>{NeedsYouWording.place(where)}</span>
        <span aria-hidden="true">·</span>
      {/if}
      {#if due !== null}
        <span class="due" data-late={due === 'Overdue' || due === 'Due today'}>
          {due}
        </span>
      {:else}
        <time datetime={item.openedAt.toISOString()}>{waiting}</time>
      {/if}
    </p>
    <div class="actions">
      <a
        class="session-link"
        href={NeedsYouLink.href(item)}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
      >
        {NeedsYouLink.label(item)}
      </a>
      {#if item.kind === 'stopped_responding'}
        <button
          type="button"
          class="dismiss"
          disabled={dismissing}
          onclick={dismiss}
        >
          Dismiss
        </button>
      {/if}
    </div>
    {#if dismissFailed}
      <p class="failure" role="alert">
        Couldn’t dismiss this. It’s still here, so try again.
      </p>
    {/if}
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

  .pill-line {
    margin-bottom: var(--space-1);
  }

  .pill {
    display: inline-block;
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

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    align-items: center;
    margin-top: var(--space-1);
  }

  .dismiss {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .dismiss:hover:not(:disabled) {
    border-color: var(--ink-muted);
  }

  .dismiss:disabled {
    color: var(--ink-muted);
    cursor: progress;
  }

  .failure {
    margin-top: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }

  .session-link {
    position: relative;
    display: inline-block;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .session-link::after {
    content: '';
    position: absolute;
    inset-block: min(0px, calc((100% - var(--touch-target)) / 2));
    inset-inline: 0;
  }

  .due[data-late='true'] {
    font-weight: var(--font-weight-semibold);
    color: var(--warn);
  }

  .agent {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }
</style>
