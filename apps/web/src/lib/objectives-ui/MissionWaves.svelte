<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { MissionWave } from '#lib/objectives/mission/mission-rows.ts';

  let { waves }: { waves: MissionWave[] } = $props();
</script>

<ol class="waves" aria-label="Waves">
  {#each waves as wave (wave.number)}
    <li
      class="wave"
      data-standing={wave.standing}
      aria-current={wave.standing === 'now' ? 'step' : undefined}
    >
      <div class="head">
        <span class="name">{wave.title}</span>
        <AgentTonePill label={wave.label} tone={wave.tone} />
      </div>
      <ul class="tickets" aria-label="{wave.title} tickets">
        {#each wave.tickets as ticket (ticket.id)}
          <li class="ticket" data-state={ticket.state}>
            <span class="text">
              <span class="reference">{ticket.reference}</span>
              <span>{ticket.title}</span>
            </span>
            <span>
              <AgentTonePill label={ticket.label} tone={ticket.tone} />
            </span>
          </li>
        {/each}
      </ul>
    </li>
  {/each}
</ol>

<style>
  .waves {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-3);
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .wave {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .wave[data-standing='now'] {
    border-color: var(--ink);
    box-shadow: var(--shadow-bubble);
  }

  .wave[data-standing='blocked'] {
    border-style: dashed;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-1) var(--space-2);
    font-weight: var(--font-weight-semibold);
  }

  .tickets {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
  }

  .ticket {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding-block: var(--space-2);
    border-top: var(--border-hairline) solid var(--line);
    overflow-wrap: anywhere;
  }

  .text {
    min-width: 0;
  }

  .reference {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
