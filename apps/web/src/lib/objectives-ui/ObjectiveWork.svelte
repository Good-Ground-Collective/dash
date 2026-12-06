<script lang="ts">
  import type {
    ObjectiveDetail,
    WorkGroup,
  } from '#lib/objectives/objective-detail.ts';

  let { detail }: { detail: ObjectiveDetail } = $props();

  let expanded = $state<Record<string, boolean>>({});

  const listed = (group: WorkGroup) =>
    expanded[group.key] === true
      ? [...group.visible, ...group.collapsed]
      : group.visible;
</script>

<section class="work" aria-labelledby="work-title" data-part="objective-work">
  <header class="title-row">
    <h2 id="work-title">Work</h2>
  </header>
  {#each detail.groups as group (group.key)}
    <section
      class="group"
      aria-labelledby={`work-${group.key}`}
      data-group={group.key}
    >
      <h3 id={`work-${group.key}`}>
        <span class="mark {group.key}" aria-hidden="true"></span>
        {group.title}
        <span class="count">{group.count}</span>
      </h3>
      <ul class="tickets">
        {#each listed(group) as ticket (ticket.id)}
          <li class="ticket" data-ticket={ticket.id}>
            <a href={ticket.href} target="_blank" rel="noreferrer">
              {ticket.title}
            </a>
            <span class="state">{ticket.stateLabel}</span>
          </li>
        {/each}
      </ul>
      {#if group.collapsed.length > 0}
        <button
          type="button"
          class="more"
          aria-expanded={expanded[group.key] === true}
          onclick={() => {
            expanded[group.key] = expanded[group.key] !== true;
          }}
        >
          {expanded[group.key] === true
            ? 'Show fewer'
            : `Show ${String(group.collapsed.length)} more`}
        </button>
      {/if}
    </section>
  {:else}
    <p class="empty">No tickets yet.</p>
  {/each}
  {#if detail.hiddenCount > 0}
    <a class="rest" href={detail.href} target="_blank" rel="noreferrer">
      {detail.hiddenCount} more on {detail.source.tracker}
    </a>
  {/if}
</section>

<style>
  .work {
    min-width: 0;
    overflow: hidden;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .title-row {
    padding: var(--space-4) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .group {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-5);
  }

  .group + .group {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  h3 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .count {
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .mark {
    flex: none;
    box-sizing: border-box;
    width: 0.625rem;
    height: 0.625rem;
    border: var(--border-hairline) solid var(--ink-muted);
    border-radius: var(--radius-pill);
  }

  .mark.done {
    border-color: var(--ok);
    background: var(--ok);
  }

  .mark.review {
    border-color: var(--warn);
    background: var(--warn);
  }

  .mark.doing {
    background: var(--ink-muted);
  }

  .tickets {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ticket {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    font-size: var(--font-size-sm);
  }

  .ticket a {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
    color: var(--ink);
    text-decoration: none;
  }

  .ticket a:hover,
  .rest:hover {
    text-decoration: underline;
  }

  .state {
    flex: none;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .more {
    justify-self: start;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
    text-decoration: underline;
    cursor: pointer;
  }

  .rest {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    text-decoration: none;
  }

  .empty {
    padding: var(--space-4) var(--space-5);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
