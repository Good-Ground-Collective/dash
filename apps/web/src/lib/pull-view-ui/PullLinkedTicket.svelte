<script lang="ts">
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';
  import ProgressMeter from '#lib/objectives-ui/ProgressMeter.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let { view }: { view: PullView } = $props();

  const management = getConnectionManagement();

  let tickets = $derived(view.linkedTickets);
  let mentioned = $derived(view.mentionedTickets);
</script>

<PullPanel
  id="pull-linked-ticket-title"
  panel="linkedTicket"
  title="Linked ticket"
>
  {#if tickets.length === 0 && mentioned.links.length === 0}
    <p class="empty">
      No linked ticket.
      {#if mentioned.offerRules && management.allowed}
        <a class="settings" href="/settings/ticket-links">
          Add ticket links in Settings → GitHub → Ticket links
        </a>
      {/if}
    </p>
  {:else}
    <ul class="tickets">
      {#each tickets as ticket (ticket.key)}
        <li class="ticket" data-ticket={ticket.key}>
          <a class="issue" href={ticket.url} target="_blank" rel="noreferrer">
            <span class="reference">{ticket.reference}</span>
            {#if ticket.title !== null}
              <span class="issue-title">{ticket.title}</span>
            {/if}
            <span class="visually-hidden">(opens GitHub)</span>
          </a>
          {#each ticket.placements as placement (placement.kind)}
            <p class="objective" data-kind={placement.kind}>
              <span class="kind">{placement.label}</span>
              <a
                class="objective-title"
                href={placement.objective.href}
                target="_blank"
                rel="noreferrer"
              >
                {placement.objective.title}
                <span class="visually-hidden">
                  (opens {placement.objective.sourceLabel})
                </span>
              </a>
              <ProgressMeter progress={placement.objective.progress} />
            </p>
          {/each}
        </li>
      {/each}
      {#each mentioned.links as ticket (ticket.key.toLowerCase())}
        <li class="ticket" data-mentioned={ticket.key}>
          <a
            class="issue"
            href={ticket.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span class="reference">{ticket.label}</span>
            <span class="visually-hidden">(opens in a new tab)</span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</PullPanel>

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .settings {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
    color: var(--ink);
  }

  .tickets {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ticket {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .ticket:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .issue,
  .objective-title {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    min-height: var(--touch-target);
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink);
  }

  .reference {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .issue-title {
    font-weight: var(--font-weight-medium);
  }

  .objective {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-3);
    min-width: 0;
    margin: 0;
    font-size: var(--font-size-sm);
  }

  .kind {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
