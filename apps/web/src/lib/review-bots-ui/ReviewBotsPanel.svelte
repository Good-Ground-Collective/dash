<script lang="ts">
  import type { ReviewBotsClient } from '#lib/api/review-bots/review-bots.ts';
  import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
  import ReviewBotsConnection from '#lib/review-bots-ui/ReviewBotsConnection.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    github,
    client,
  }: { github: GithubFeedState | null; client: ReviewBotsClient } = $props();

  const management = getConnectionManagement();
</script>

<p class="intro">
  A review bot’s review shows beside a pull request in the review queue. Each
  GitHub connection has its own list, because each organisation runs its own
  bots. A connection you haven’t changed uses Dash’s default bot.
</p>

{#if github === null || github.status === 'failed'}
  <section class="panel" aria-label="Review bots">
    <p class="muted">
      Mission Control didn’t send your GitHub connections. Reload to try again.
    </p>
  </section>
{:else if github.feed.connections.length === 0}
  <section class="panel" aria-label="Review bots">
    <p class="muted">
      {management.allowed
        ? 'You have no GitHub connections yet. Connect one under Connections, then choose its review bots here.'
        : 'No GitHub connections'}
    </p>
  </section>
{:else}
  {#each github.feed.connections as connection (connection.id)}
    <ReviewBotsConnection {connection} {client} />
  {/each}
{/if}

<style>
  .intro,
  .muted {
    color: var(--ink-muted);
  }

  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }
</style>
