<script lang="ts">
  import type { CiTile } from '#lib/github-feed/ci-types.ts';

  let {
    tiles,
    onOpen,
  }: {
    tiles: CiTile[];
    onOpen: (panel: string, trigger: HTMLElement) => void;
  } = $props();
</script>

<div class="tiles">
  {#each tiles as tile (tile.key)}
    <button
      type="button"
      class="tile"
      class:bad={tile.tone === 'bad' && tile.count > 0}
      onclick={(event) => {
        onOpen(tile.panel, event.currentTarget);
      }}
    >
      <span class="label">{tile.label}</span>
      <span class="count">{tile.count}</span>
      <span class="detail">{tile.detail}</span>
    </button>
  {/each}
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-3);
  }

  .tile {
    display: grid;
    align-content: start;
    gap: 2px;
    min-height: 6rem;
    padding: var(--space-3) var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .tile:hover {
    background: var(--faint);
  }

  .tile.bad {
    border-color: var(--bad);
  }

  .label,
  .detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .label {
    font-weight: var(--font-weight-medium);
  }

  .count {
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.02em;
    line-height: var(--line-height-tight);
  }

  .bad .count {
    color: var(--bad);
  }

  @media (width < 40rem) {
    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
