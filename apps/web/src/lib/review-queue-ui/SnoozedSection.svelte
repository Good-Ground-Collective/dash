<script lang="ts">
  import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import { ReviewQueueLinks } from '#lib/review-queue/review-queue-links.ts';

  let {
    rows,
    now,
    failedIds,
    onUnsnooze,
  }: {
    rows: FeedRow[];
    now: Date;
    failedIds: ReadonlySet<string>;
    onUnsnooze: (row: FeedRow) => void;
  } = $props();
</script>

<details class="snoozed">
  <summary>
    <svg
      class="chevron"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
    <span class="title">Snoozed</span>
    <span class="count">
      {rows.length}<span class="visually-hidden"> in total</span>
    </span>
  </summary>
  <ul>
    {#each rows as row (row.id)}
      {@const wakes = row.queue?.snoozedUntil ?? null}
      <li>
        <div class="row">
          <a class="text" href={ReviewQueueLinks.pullViewHref(row.id)}>
            <span class="name">{row.title}</span>
            <span class="meta">
              <span class="context">{row.context}</span>
              {#if wakes !== null}
                <span>
                  Wakes
                  <time datetime={wakes.toISOString()}>
                    {RelativeTime.until(wakes, now)}
                  </time>
                  or at the next push
                </span>
              {/if}
            </span>
          </a>
          <button
            type="button"
            class="unsnooze"
            onclick={() => onUnsnooze(row)}
          >
            Unsnooze<span class="visually-hidden"> {row.title}</span>
          </button>
          {#if failedIds.has(row.id)}
            <p class="failure" role="alert">
              Couldn’t unsnooze. It’s still snoozed, so try again.
            </p>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</details>

<style>
  .snoozed {
    min-width: 0;
  }

  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    margin-bottom: calc(var(--space-2) - (var(--touch-target) - 1.5rem) / 2);
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .chevron {
    flex: none;
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  @media (prefers-reduced-motion: no-preference) {
    .chevron {
      transition: transform 0.15s ease;
    }
  }

  details[open] > summary .chevron {
    transform: rotate(90deg);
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

  li:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .text {
    display: grid;
    flex: 1 1 14rem;
    gap: 2px;
    min-width: 0;
    color: var(--ink);
    text-decoration: none;
  }

  .text:hover .name {
    text-decoration: underline;
  }

  .name {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-3);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .context {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }

  .unsnooze {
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

  .unsnooze:hover {
    border-color: var(--ink-muted);
  }

  .failure {
    flex: 1 0 100%;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }
</style>
