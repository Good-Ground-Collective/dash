<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { type SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { goto } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpReviewSnoozes } from '#lib/api/review-snoozes/review-snoozes.ts';
  import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
  import type { FeedGroup } from '#lib/github-feed/feed-view.ts';
  import { QueueKeys } from '#lib/review-queue/queue-keys.ts';
  import { ReviewQueueLayout } from '#lib/review-queue/review-queue-layout.ts';
  import type { SnoozeOverride } from '#lib/review-queue/review-queue-layout.ts';
  import { ReviewQueueLinks } from '#lib/review-queue/review-queue-links.ts';
  import type { SnoozeOption } from '#lib/review-queue/snooze-times.ts';
  import DependencyUpdatesSection from '#lib/review-queue-ui/DependencyUpdatesSection.svelte';
  import ReviewQueueRow from '#lib/review-queue-ui/ReviewQueueRow.svelte';
  import SnoozedSection from '#lib/review-queue-ui/SnoozedSection.svelte';

  let {
    groups: feedGroups,
    fromBots: feedFromBots,
    snoozed: feedSnoozed,
    overrides,
    now,
    timeZone,
  }: {
    groups: FeedGroup[];
    /** The requests from bot accounts, shown in the collapsed Dependency updates section. */
    fromBots: FeedRow[];
    snoozed: FeedRow[];
    /** The person's own snoozes and unsnoozes, owned by the page so the tab count follows them too. */
    overrides: SvelteMap<string, SnoozeOverride>;
    /** The page clock: a snooze ending at or before it has lapsed, and its row is back in its group. */
    now: Date;
    timeZone: string;
  } = $props();

  const snoozes = HttpReviewSnoozes.inBrowser({ baseUrl: API_BASE_URL });
  const snoozeFailures = new SvelteSet<string>();
  const unsnoozeFailures = new SvelteSet<string>();

  let queue = $derived(
    ReviewQueueLayout.apply({
      queue: {
        groups: feedGroups,
        fromBots: feedFromBots,
        snoozed: feedSnoozed,
      },
      overrides,
      now,
    }),
  );
  let groups = $derived(queue.groups);
  let dependencyUpdatesOpen = $state(false);

  $effect(() => {
    const settled = ReviewQueueLayout.settledIds({
      queue: {
        groups: feedGroups,
        fromBots: feedFromBots,
        snoozed: feedSnoozed,
      },
      overrides,
    });
    for (const id of settled) overrides.delete(id);
  });

  let selectedId = $state<string | null>(null);
  let pickerRowId = $state<string | null>(null);
  let list = $state<HTMLElement>();
  /** Set once the page is interactive, so the keys are live. */
  let ready = $state(false);

  onMount(() => {
    ready = true;
  });

  let rows = $derived([
    ...groups.flatMap((group) => group.rows),
    ...(dependencyUpdatesOpen ? queue.fromBots : []),
  ]);
  let selected = $derived(rows.find((row) => row.id === selectedId) ?? null);

  function focusSelected(): void {
    void tick().then(() => {
      const link = list?.querySelector<HTMLElement>('[aria-current="true"] a');
      link?.focus();
      link?.scrollIntoView({ block: 'nearest' });
    });
  }

  function move(step: 1 | -1): void {
    if (rows.length === 0) return;
    const at = rows.findIndex((row) => row.id === selectedId);
    const next =
      at === -1 ? 0 : Math.min(Math.max(at + step, 0), rows.length - 1);
    selectedId = rows[next]?.id ?? null;
    focusSelected();
  }

  /** The row to select once `id` leaves the queue: the one after it, else the one before, else the current selection. Read before the row is moved. */
  function selectionWithout(id: string): string | null {
    if (selectedId !== id) return selectedId;
    const at = rows.findIndex((row) => row.id === id);
    return (rows[at + 1] ?? rows[at - 1])?.id ?? null;
  }

  async function snooze(row: FeedRow, option: SnoozeOption): Promise<void> {
    const facts = row.queue;
    if (facts === undefined) return;

    snoozeFailures.delete(row.id);
    const mine: SnoozeOverride = {
      snoozedUntil: option.until,
      feedSaid: facts.feedSnoozedUntil,
      headSha: facts.headSha,
    };
    const neighbour = selectionWithout(row.id);
    overrides.set(row.id, mine);
    if (neighbour !== selectedId) {
      selectedId = neighbour;
      focusSelected();
    }
    try {
      await snoozes.snooze({
        pullRequestId: row.id,
        headSha: facts.headSha,
        until: option.until,
      });
    } catch {
      if (overrides.get(row.id) === mine) overrides.delete(row.id);
      snoozeFailures.add(row.id);
    }
  }

  async function unsnooze(row: FeedRow): Promise<void> {
    unsnoozeFailures.delete(row.id);
    const mine: SnoozeOverride = {
      snoozedUntil: null,
      feedSaid: row.queue?.feedSnoozedUntil ?? null,
      headSha: row.queue?.headSha ?? '',
    };
    overrides.set(row.id, mine);
    try {
      await snoozes.unsnooze({ pullRequestId: row.id });
    } catch {
      if (overrides.get(row.id) === mine) overrides.delete(row.id);
      unsnoozeFailures.add(row.id);
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    const action = QueueKeys.actionOfEvent(event, document);
    if (action === 'next') move(1);
    else if (action === 'previous') move(-1);
    else if (action === 'open' && selected !== null) {
      void goto(ReviewQueueLinks.pullViewHref(selected.id));
    } else if (action === 'openGithub' && selected !== null) {
      window.open(selected.href, '_blank', 'noreferrer');
    } else if (action === 'snooze' && selected !== null) {
      pickerRowId = selected.id;
    } else return;
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet queueRow(row: FeedRow)}
  <ReviewQueueRow
    {row}
    href={ReviewQueueLinks.pullViewHref(row.id)}
    selected={row.id === selected?.id}
    {timeZone}
    bind:pickerOpen={
      () => pickerRowId === row.id,
      (open) => {
        if (open) pickerRowId = row.id;
        else if (pickerRowId === row.id) pickerRowId = null;
      }
    }
    snoozeFailed={snoozeFailures.has(row.id)}
    onSnooze={(option) => snooze(row, option)}
  />
{/snippet}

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
            {@render queueRow(row)}
          {/each}
        </ul>
      {/if}
    </section>
  {/each}
  {#if queue.snoozed.length > 0}
    <SnoozedSection
      rows={queue.snoozed}
      {now}
      failedIds={unsnoozeFailures}
      onUnsnooze={unsnooze}
    />
  {/if}
  {#if queue.fromBots.length > 0}
    <DependencyUpdatesSection
      rows={queue.fromBots}
      bind:open={dependencyUpdatesOpen}
      row={queueRow}
    />
  {/if}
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
