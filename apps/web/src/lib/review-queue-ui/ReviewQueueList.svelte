<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import type { FeedGroup } from '#lib/github-feed/feed-view.ts';
  import { QueueKeys } from '#lib/review-queue/queue-keys.ts';
  import { ReviewQueueLinks } from '#lib/review-queue/review-queue-links.ts';
  import ReviewQueueRow from '#lib/review-queue-ui/ReviewQueueRow.svelte';

  let { groups }: { groups: FeedGroup[] } = $props();

  let selectedId = $state<string | null>(null);
  let list = $state<HTMLElement>();
  /** Set once the page is interactive, so the keys are live. */
  let ready = $state(false);

  onMount(() => {
    ready = true;
  });

  let rows = $derived(groups.flatMap((group) => group.rows));
  let selected = $derived(rows.find((row) => row.id === selectedId) ?? null);

  function move(step: 1 | -1): void {
    if (rows.length === 0) return;
    const at = rows.findIndex((row) => row.id === selectedId);
    const next =
      at === -1 ? 0 : Math.min(Math.max(at + step, 0), rows.length - 1);
    selectedId = rows[next]?.id ?? null;
    void tick().then(() => {
      const link = list?.querySelector<HTMLElement>('[aria-current="true"] a');
      link?.focus();
      link?.scrollIntoView({ block: 'nearest' });
    });
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = QueueKeys.actionOfEvent(event, document);
    if (action === 'next') move(1);
    else if (action === 'previous') move(-1);
    else if (action === 'open' && selected !== null) {
      void goto(ReviewQueueLinks.pullViewHref(selected.id));
    } else if (action === 'openGithub' && selected !== null) {
      window.open(selected.href, '_blank', 'noreferrer');
    } else return;
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="queue" bind:this={list} data-ready={ready ? '' : undefined}>
  {#each groups as group (group.key)}
    {@const headingId = `feed-${group.key}`}
    <section class="group" aria-labelledby={headingId}>
      <header>
        <h2 id={headingId} class="title">{group.title}</h2>
        <span class="count">
          {group.rows.length}<span class="visually-hidden"> in total</span>
        </span>
      </header>
      {#if group.rows.length === 0}
        <p class="empty">{group.empty}</p>
      {:else}
        <ul>
          {#each group.rows as row (row.id)}
            <ReviewQueueRow
              {row}
              href={ReviewQueueLinks.pullViewHref(row.id)}
              selected={row.id === selected?.id}
            />
          {/each}
        </ul>
      {/if}
    </section>
  {/each}
</div>

<style>
  .queue {
    display: grid;
    gap: var(--space-5);
  }

  .group {
    display: grid;
    align-content: start;
    gap: var(--space-2);
    min-width: 0;
  }

  header {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }

  .title {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .count {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
  }

  ul {
    margin: 0;
    padding: 0;
    overflow: hidden;
    list-style: none;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    border: var(--border-hairline) dashed var(--line);
    border-radius: var(--radius-control);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
