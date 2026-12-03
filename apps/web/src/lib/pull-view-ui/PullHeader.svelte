<script lang="ts">
  import type { PullView } from '#lib/pull-view/pull-view.ts';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';

  let { view, titleId }: { view: PullView; titleId: string } = $props();
</script>

<header class="intro">
  <h1 id={titleId}>{view.title}</h1>
  <p class="meta">
    <span class="context">{view.context}</span>
    {#if view.author !== null}
      <span class="by">
        <span class="separator" aria-hidden="true">·</span>
        <PersonAvatar
          name={view.author.name}
          avatarUrl={view.author.avatarUrl}
          decorative
        />
        by {view.author.name}
      </span>
    {/if}
    <span class="separator" aria-hidden="true">·</span>
    <time datetime={view.openedAt.toISOString()}>opened {view.opened}</time>
  </p>

  {#if view.badges.length > 0}
    <ul class="badges" aria-label="Status">
      {#each view.badges as badge (badge.label)}
        <li class="badge {badge.tone}" data-part="status-badge">
          {badge.label}
        </li>
      {/each}
    </ul>
  {/if}

  {#if view.placement !== null}
    <p class="placement">
      <strong>{view.placement.group}</strong>
      {#if view.placement.reason !== null}
        <span class="reason">· {view.placement.reason}</span>
      {/if}
    </p>
  {/if}

  <a class="open" href={view.githubUrl} target="_blank" rel="noreferrer">
    Open in GitHub<span class="visually-hidden"> (opens GitHub)</span>
  </a>
</header>

<style>
  .intro {
    display: grid;
    gap: var(--space-2);
    justify-items: start;
    min-width: 0;
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1);
    font-size: var(--font-size-sm);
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

  .badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .badge {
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

  .placement {
    font-size: var(--font-size-sm);
  }

  .reason {
    color: var(--ink-muted);
  }

  .open {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
  }

  .open:hover {
    background: var(--faint);
  }
</style>
