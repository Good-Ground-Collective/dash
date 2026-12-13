<script lang="ts">
  import type { MissionWave } from '#lib/objectives/mission/mission-rows.ts';

  let { waves }: { waves: MissionWave[] } = $props();

  const detail = (wave: MissionWave) =>
    [
      `${String(wave.done)} of ${String(wave.total)} done`,
      wave.merged > 0 ? `${String(wave.merged)} merged` : null,
      wave.inReview > 0 ? `${String(wave.inReview)} in review` : null,
    ]
      .filter((part) => part !== null)
      .join(' · ');
</script>

<ol class="waves" aria-label="Waves">
  {#each waves as wave (wave.number)}
    <li class="wave" data-standing={wave.standing}>
      <span class="head">
        <span class="name">Wave {wave.number}</span>
        <span class="standing">{wave.label}</span>
      </span>
      <span class="detail">{detail(wave)}</span>
      {#if wave.tickets.length > 0}
        <ul class="tickets" aria-label="Wave {wave.number} tickets">
          {#each wave.tickets as ticket (ticket.id)}
            <li class="ticket" data-state={ticket.state}>
              <span class="reference">{ticket.reference}</span>
              <span class="title">{ticket.title}</span>
              <span class="state">{ticket.label}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </li>
  {/each}
</ol>

<style>
  .waves {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .wave {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .wave[data-standing='now'] {
    background: var(--mark);
    color: var(--ink);
  }

  .wave[data-standing='blocked'] {
    border-style: dashed;
    color: var(--ink-muted);
  }

  .wave[data-standing='done'] .standing {
    color: var(--ok);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-1) var(--space-2);
    font-weight: var(--font-weight-semibold);
  }

  .standing {
    font-size: var(--font-size-xs);
  }

  .tickets {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
  }

  .ticket {
    display: grid;
    gap: 0 var(--space-2);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .reference {
    font-family: var(--font-mono);
    opacity: 0.85;
  }

  .state {
    font-weight: var(--font-weight-semibold);
  }

  .ticket[data-state='done'] .state {
    color: var(--ok);
  }

  .detail {
    font-size: var(--font-size-xs);
    color: inherit;
    opacity: 0.85;
  }
</style>
