<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type {
    OverviewAttentionRow,
    OverviewIncompleteEpic,
  } from '#lib/objectives/overview/objective-overview-types.ts';
  import OverviewNotices from '#lib/objectives-ui/overview/OverviewNotices.svelte';
  import OverviewPanel from '#lib/objectives-ui/overview/OverviewPanel.svelte';

  let {
    rows,
    notices,
  }: {
    rows: OverviewAttentionRow[];
    notices: OverviewIncompleteEpic[];
  } = $props();
</script>

<OverviewPanel
  heading={{
    id: 'overview-attention',
    title: 'Needs attention',
    count: rows.length,
  }}
  part="overview-attention"
>
  <ul>
    {#each rows as row (row.id)}
      <li data-ticket={row.id}>
        <p class="ticket"><span class="ref">{row.ref}</span> {row.title}</p>
        <p class="epic">{row.epicTitle}</p>
        <div class="actions">
          <span class="reasons">
            {#each row.reasons as reason (reason.kind)}
              <AgentTonePill label={reason.label} tone={reason.tone} />
            {/each}
          </span>
          <a
            class="open"
            href={row.href}
            target="_blank"
            rel="noreferrer"
            aria-label={row.openName}
          >
            Open
          </a>
        </div>
      </li>
    {/each}
  </ul>
  <OverviewNotices {notices} />
</OverviewPanel>

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .ticket {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .ref {
    color: var(--ink-muted);
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
  }

  .epic {
    overflow-wrap: anywhere;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .reasons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    min-width: 0;
  }

  .reasons :global(.pill) {
    border-radius: var(--radius-panel);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .open {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    color: var(--ink);
    font-weight: var(--font-weight-semibold);
    text-decoration: none;
  }
</style>
