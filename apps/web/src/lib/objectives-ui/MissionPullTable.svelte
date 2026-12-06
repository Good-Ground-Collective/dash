<script lang="ts">
  import type { MissionPullRow } from '#lib/objectives/mission/mission-rows.ts';

  let { pulls }: { pulls: MissionPullRow[] } = $props();

  const toneClass = (tone: MissionPullRow['verdictTone']) =>
    tone === 'muted' ? 'neutral' : tone;
</script>

<div class="frame">
  <table class="pulls" aria-label="Pull requests">
    <thead>
      <tr>
        <th scope="col">PR</th>
        <th scope="col">Verdict</th>
        <th scope="col">Ticket</th>
        <th scope="col">Why</th>
      </tr>
    </thead>
    <tbody>
      {#each pulls as pull (pull.number)}
        <tr data-pull={pull.number} data-bucket={pull.bucket}>
          <th scope="row" class="number">
            {#if pull.href !== null}
              <a class="link" href={pull.href} target="_blank" rel="noreferrer">
                {pull.reference}<span class="visually-hidden">
                  (opens GitHub)
                </span>
              </a>
            {:else}
              <span class="link">{pull.reference}</span>
            {/if}
            {#if pull.pullState !== null}
              <span class="state" data-state={pull.pullState.toLowerCase()}>
                {pull.pullState}
              </span>
            {/if}
          </th>
          <td class="verdict">
            <span
              class="badge {toneClass(pull.verdictTone)}"
              data-part="status-badge"
            >
              {pull.verdict}
            </span>
          </td>
          <td class="ticket">
            <span class="reference">{pull.ticketReference}</span>
            {pull.ticketTitle}
          </td>
          <td class="why">
            {#if pull.reasons.length === 0}
              <span class="muted">No reasons given</span>
            {:else}
              <ul class="reasons">
                {#each pull.reasons as reason, index (index)}
                  <li title={reason.detail === '' ? undefined : reason.detail}>
                    {reason.word}
                  </li>
                {/each}
              </ul>
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .frame {
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    overflow: hidden;
  }

  .pulls,
  tbody {
    display: block;
    font-size: var(--font-size-sm);
  }

  thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0 var(--space-3);
    align-items: center;
    padding: var(--space-1) var(--space-3);
  }

  tbody tr + tr {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  th,
  td {
    min-width: 0;
    padding: 0;
    text-align: left;
    font-weight: var(--font-weight-regular);
    overflow-wrap: anywhere;
  }

  .number {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
  }

  .verdict {
    justify-self: end;
  }

  .ticket,
  .why {
    grid-column: 1 / -1;
  }

  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .reference {
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .why {
    padding-bottom: var(--space-2);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .state {
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .state[data-state='merged'] {
    border-color: var(--ok);
    color: var(--ok);
  }

  .reasons {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-3);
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
</style>
