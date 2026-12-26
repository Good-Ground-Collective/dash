<script lang="ts">
  import type { MissionWaiting } from '#lib/objectives/mission/mission-rows.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  /** The mission's tickets waiting on you. Its questions are in the Decisions panel. */
  let { waiting }: { waiting: MissionWaiting[] } = $props();
</script>

{#if waiting.length > 0}
  <div class="callout" data-part="waiting-on-you">
    <div class="what">
      <AgentTonePill label="Waiting on you" tone="warn" />
      <ul class="tickets" aria-label="Tickets waiting on you">
        {#each waiting as ticket (ticket.id)}
          <li>
            <span class="reference">{ticket.reference}</span>
            {ticket.title}
            {#if ticket.reasons.length > 0}
              <ul class="reasons" aria-label="Why {ticket.reference} waits">
                {#each ticket.reasons as reason, index (index)}
                  <li>{reason}</li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ul>
    </div>
  </div>
{/if}

<style>
  .callout {
    padding: var(--space-3) var(--space-4);
    border: var(--border-hairline) solid var(--warn);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .what {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
    min-width: 0;
  }

  .tickets {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
    color: var(--ink);
  }

  .reasons {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .reference {
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }
</style>
