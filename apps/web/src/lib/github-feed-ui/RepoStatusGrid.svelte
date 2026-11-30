<script lang="ts">
  import type { CiSquare, FailingCheckSet } from '#lib/github-feed/ci-types.ts';

  let {
    squares,
    onOpen,
    onOpenChecks,
  }: {
    squares: CiSquare[];
    onOpen: (panel: string, trigger: HTMLElement) => void;
    onOpenChecks: (set: FailingCheckSet, trigger: HTMLElement) => void;
  } = $props();

  const legend = [
    { state: 'failing', label: 'Watched check failing' },
    { state: 'running', label: 'Running' },
    { state: 'passing', label: 'Passing' },
    { state: 'unwatched', label: 'Nothing watched' },
  ] as const;
</script>

<div class="grid-body">
  {#if squares.length === 0}
    <p class="empty">No default branches have been read yet.</p>
  {:else}
    <ul class="squares" aria-label="Repos by watched state">
      {#each squares as square (square.repository)}
        <li>
          <button
            type="button"
            class="square {square.state}"
            aria-label={square.name}
            title={square.name}
            onclick={(event) => {
              if (square.failingChecks)
                onOpenChecks(square.failingChecks, event.currentTarget);
              else onOpen(square.panel, event.currentTarget);
            }}
          ></button>
        </li>
      {/each}
    </ul>
  {/if}
  <ul class="legend" aria-label="Legend">
    {#each legend as entry (entry.state)}
      <li>
        <span class="swatch {entry.state}" aria-hidden="true"></span>
        {entry.label}
      </li>
    {/each}
  </ul>
</div>

<style>
  .grid-body {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4) var(--density-row-inline);
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .squares {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(1.75rem, 1fr));
    gap: var(--space-1);
  }

  .square {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 5px;
    cursor: pointer;
  }

  .square:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .failing {
    background: var(--bad);
    border: 2px solid color-mix(in srgb, var(--bad) 40%, var(--ink));
  }

  .running {
    background: var(--warn);
  }

  .passing {
    background: var(--ok);
  }

  .unwatched {
    background: var(--line);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }

  .swatch {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 3px;
  }

  .swatch.failing {
    border-width: 2px;
  }

  @media (width < 40rem) {
    .squares {
      grid-template-columns: repeat(
        auto-fill,
        minmax(var(--touch-target), 1fr)
      );
    }
  }
</style>
