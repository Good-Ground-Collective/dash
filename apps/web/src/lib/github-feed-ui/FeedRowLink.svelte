<script lang="ts">
  import { getCheckInspector } from '#lib/github-feed/check-modal/check-inspector.ts';
  import type { FeedRow } from '#lib/github-feed/feed-rows.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';

  let { row }: { row: FeedRow } = $props();

  const inspector = getCheckInspector();

  let opensChecks = $derived(row.badges.some((badge) => badge.action));
</script>

{#snippet meta()}
  <span class="meta">
    <span class="context">
      {row.context}<span class="separator" aria-hidden="true">·</span>
    </span>
    {#if row.detail !== null}
      <span class="by">
        {#if row.person !== null}
          <PersonAvatar
            name={row.person.name}
            avatarUrl={row.person.avatarUrl}
            decorative
          />
        {/if}
        {row.detail}<span class="separator" aria-hidden="true">·</span>
      </span>
    {/if}
    <time datetime={row.updatedAt.toISOString()}>
      {RelativeTime.since(row.updatedAt)}
    </time>
  </span>
{/snippet}

<li>
  {#if opensChecks}
    <div class="row checks">
      <span class="text">
        <a
          class="title title-link"
          href={row.href}
          target="_blank"
          rel="noreferrer"
        >
          {row.title}<span class="visually-hidden"> (opens GitHub)</span>
        </a>
        {@render meta()}
      </span>
      <span class="badges">
        {#each row.badges as badge (badge.label)}
          {#if badge.action}
            {@const set = badge.action}
            <button
              type="button"
              class="pill"
              onclick={(event) =>
                inspector.openChecks(set, event.currentTarget)}
            >
              <span class="badge {badge.tone}" data-part="status-badge">
                {badge.label}
              </span>
              <span class="visually-hidden"> (shows the failing checks)</span>
            </button>
          {:else}
            <span class="badge {badge.tone}" data-part="status-badge">
              {badge.label}
            </span>
          {/if}
        {/each}
      </span>
    </div>
  {:else}
    <a class="row" href={row.href} target="_blank" rel="noreferrer">
      <span class="text">
        <span class="title">{row.title}</span>
        {@render meta()}
      </span>
      {#if row.badges.length > 0}
        <span class="badges">
          {#each row.badges as badge (badge.label)}
            <span class="badge {badge.tone}" data-part="status-badge">
              {badge.label}
            </span>
          {/each}
        </span>
      {/if}
      <span class="visually-hidden">(opens GitHub)</span>
    </a>
  {/if}
</li>

<style>
  li:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
    color: var(--ink);
    text-decoration: none;
  }

  .row:hover {
    background: var(--faint);
  }

  .row:hover .title {
    text-decoration: underline;
  }

  .row.checks {
    position: relative;
  }

  .title-link {
    position: relative;
    z-index: 1;
    color: var(--ink);
    text-decoration: none;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .pill::after {
    content: '';
    position: absolute;
    inset: 0;
  }

  .pill:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .pill:hover .badge {
    text-decoration: underline;
  }

  .text {
    display: grid;
    flex: 1 1 14rem;
    gap: 2px;
    min-width: 0;
  }

  .title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .by {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }

  .context {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
  }

  .separator {
    margin-left: var(--space-1);
    font-family: var(--font-body);
    white-space: nowrap;
  }

  .badges {
    display: flex;
    flex: 0 1 auto;
    max-width: 100%;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }

  .badge {
    display: inline-block;
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    white-space: nowrap;
    border: var(--status-badge-border, none);
  }

  .badge.ok {
    background: var(--status-badge-bg, var(--ok-surface));
    color: var(--ok);
  }

  .badge.warn {
    background: var(--status-badge-bg, var(--warn-surface));
    color: var(--warn);
  }

  .badge.bad {
    background: var(--status-badge-bg, var(--bad-surface));
    color: var(--bad);
  }

  .badge.neutral {
    background: var(--status-badge-bg, var(--faint));
    color: var(--ink-muted);
  }
</style>
