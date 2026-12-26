<script lang="ts">
  import type { TicketLinksClient } from '#lib/api/ticket-links/ticket-links.ts';
  import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
  import TicketLinksConnection from '#lib/ticket-links-ui/TicketLinksConnection.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    github,
    client,
  }: { github: GithubFeedState | null; client: TicketLinksClient } = $props();

  const management = getConnectionManagement();
</script>

{#if management.allowed}
  <section class="panel help" aria-label="How ticket links work">
    <p>
      Teams often name a ticket in a pull request, such as <code>
        ABC-1234
      </code>. A ticket link says where those tickets live. Each GitHub
      connection has its own list, because each organisation tracks work in its
      own place.
    </p>
    <p>
      A rule is a prefix, such as <code>ABC-</code>, and the address of a ticket
      with <code>{'<num>'}</code> where its number goes. Dash puts the number in
      when it links a ticket. The address must start with <code>https://</code>
      and contain <code>{'<num>'}</code> once.
    </p>
    <ul>
      <li>
        Jira: prefix <code>ABC-</code>, address
        <code>https://example.atlassian.net/browse/ABC-{'<num>'}</code>
      </li>
      <li>
        Linear: prefix <code>LIN-</code>, address
        <code>https://linear.example.com/example-team/issue/LIN-{'<num>'}</code>
      </li>
    </ul>
  </section>
{/if}

{#if github === null || github.status === 'failed'}
  <section class="panel" aria-label="Ticket links">
    <p class="muted">
      Mission Control didn’t send your GitHub connections. Reload to try again.
    </p>
  </section>
{:else if github.feed.connections.length === 0}
  <section class="panel" aria-label="Ticket links">
    <p class="muted">
      {management.allowed
        ? 'You have no GitHub connections yet. Connect one under Connections, then add its ticket links here.'
        : 'No GitHub connections'}
    </p>
  </section>
{:else}
  {#each github.feed.connections as connection (connection.id)}
    <TicketLinksConnection {connection} {client} />
  {/each}
{/if}

<style>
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

  .help {
    display: grid;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  .help ul {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding-left: var(--space-5);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }
</style>
