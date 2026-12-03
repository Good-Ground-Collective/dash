<script lang="ts">
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import ProgressMeter from '#lib/objectives-ui/ProgressMeter.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();

  let tickets = $derived(view.linkedTickets);
</script>

<HomeSection id="pull-linked-ticket-title" title="Linked ticket">
  {#if tickets.length === 0}
    <p class="empty">No linked ticket.</p>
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
          {#each [ticket.epic, ticket.initiative] as objective, index (index)}
            {#if objective !== null}
              <p
                class="objective"
                data-kind={index === 0 ? 'epic' : 'initiative'}
              >
                <span class="kind">{index === 0 ? 'Epic' : 'Initiative'}</span>
                <a class="objective-title" href={objective.href}>
                  {objective.title}
                </a>
                <ProgressMeter progress={objective.progress} />
              </p>
            {/if}
          {/each}
        </li>
      {/each}
    </ul>
  {/if}
</HomeSection>

<style>
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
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
