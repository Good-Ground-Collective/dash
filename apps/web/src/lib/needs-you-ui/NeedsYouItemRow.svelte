<script lang="ts">
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { NeedsYouLink } from '#lib/needs-you/needs-you-link.ts';
  import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
  import DismissArtifactCard from '#lib/needs-you-ui/DismissArtifactCard.svelte';
  import DismissRequest from '#lib/needs-you-ui/DismissRequest.svelte';
  import DismissMention from '#lib/needs-you-ui/DismissMention.svelte';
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
  let spriteSize = $derived(item.kind === 'artifact_to_look_at' ? 48 : 32);
  const preference = getSummaryPreference();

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
      <span class="pill" data-quiet={item.kind === 'artifact_to_look_at'}>
        {NeedsYouWording.pill(item)}
      </span>
    </p>
    <p class="headline">{NeedsYouWording.headline(item)}</p>
    {#if said !== null}
      <p class="said">{said}</p>
    {/if}
    {#if item.kind === 'mention'}
      <p class="said">{item.mention.excerpt}</p>
      <p class="subject">{item.mention.subject}</p>
    {/if}
    {#if options.length > 0}
      <p class="options">
        Options: {options.map((option) => option.label).join(' · ')}
      </p>
    {/if}
    <p class="meta">
      {#if NeedsYouItemKinds.agent(item)}
        <span class="agent">{NeedsYouWording.agent(item)}</span>
        <span aria-hidden="true">·</span>
        <span>{NeedsYouWording.place(where)}</span>
        <span aria-hidden="true">·</span>
      {:else if item.kind === 'artifact_to_look_at'}
        <span class="agent">{NeedsYouWording.agent(item)}</span>
        <span aria-hidden="true">·</span>
      {/if}
      {#if due !== null}
        <span class="due" data-late={due === 'Overdue' || due === 'Due today'}>
          {due}
        </span>
      {:else}
        <time datetime={item.openedAt.toISOString()}>{waiting}</time>
      {/if}
      <span class="link-separator" aria-hidden="true">·</span>
      <a
        class="session-link"
        href={NeedsYouLink.href(item)}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
      >
        {NeedsYouLink.label(item)}
      </a>
    </p>
    {#if NeedsYouItemKinds.mention(item)}
      <div class="dismiss-slot"><DismissMention {item} /></div>
    {:else if NeedsYouItemKinds.request(item)}
      <div class="dismiss-slot"><DismissRequest {item} /></div>
    {:else if NeedsYouItemKinds.artifactToLookAt(item)}
      <div class="dismiss-slot"><DismissArtifactCard {item} /></div>
    {/if}
  </div>
</li>

<style>
  .item {
    display: flex;
    gap: var(--space-3);
    align-items: flex-start;
    padding: var(--space-3) var(--needs-you-row-inline, 0);
  }

  .item:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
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

  .pill[data-quiet='true'] {
    background: var(--faint);
    color: var(--ink-muted);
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

  .subject {
    overflow-wrap: anywhere;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .options {
    margin-top: var(--space-1);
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

  @media (width < 40rem) {
    .link-separator {
      display: none;
    }

    .session-link {
      margin-inline-start: auto;
    }

    .dismiss-slot {
      margin-top: calc(var(--touch-target) / 2);
    }
  }

  .due[data-late='true'] {
    font-weight: var(--font-weight-semibold);
    color: var(--warn);
  }

  .agent {
    overflow-wrap: anywhere;
  }
</style>
