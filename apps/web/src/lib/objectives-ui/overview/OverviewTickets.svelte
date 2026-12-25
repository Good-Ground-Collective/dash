<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { OverviewTicketList } from '#lib/objectives/overview/objective-overview-types.ts';

  let { list }: { list: OverviewTicketList } = $props();
</script>

{#if list.tickets.length === 0 && list.moreCount === 0}
  <p class="empty">No tickets yet.</p>
{:else}
  <ul>
    {#each list.tickets as ticket (ticket.id)}
      <li data-ticket={ticket.id}>
        <a class="title" href={ticket.href} target="_blank" rel="noreferrer">
          {ticket.title}
        </a>
        <AgentTonePill label={ticket.status} tone={ticket.tone} />
      </li>
    {/each}
  </ul>
  {#if list.moreCount > 0}
    <a
      class="more"
      href={list.moreHref}
      target="_blank"
      rel="noreferrer"
      aria-label={list.moreName}
    >
      {list.moreCount} more
    </a>
  {/if}
{/if}

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
    font-size: var(--font-size-sm);
  }

  .title,
  .more {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
    color: var(--ink);
    text-decoration: none;
  }

  .more {
    width: fit-content;
    color: var(--ink-muted);
  }

  .title:hover,
  .more:hover {
    text-decoration: underline;
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
