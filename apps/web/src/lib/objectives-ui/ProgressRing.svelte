<script lang="ts">
  import type { ProgressRingView } from '#lib/objectives/progress/progress-rings.ts';

  /** A row's progress as a ring button whose legend opens on hover, keyboard focus and tap. `quiet` mutes the colours for a parked or done row. */
  let {
    ring,
    size,
    quiet = false,
  }: {
    ring: ProgressRingView;
    size: 'objective' | 'epic';
    quiet?: boolean;
  } = $props();

  let root: HTMLElement | undefined = $state();
  let pinned = $state(false);
  let dismissed = $state(false);

  let arcs = $derived(
    ring.arcs.map((arc, index) => ({
      ...arc,
      offset: ring.arcs
        .slice(0, index)
        .reduce((sum, earlier) => sum + earlier.share, 0),
    })),
  );

  const closeWhenOutside = (event: Event): void => {
    if (event.target instanceof Node && root?.contains(event.target) !== true) {
      pinned = false;
    }
  };

  const closeOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || root === undefined) return;
    const showing =
      pinned || root.contains(document.activeElement) || root.matches(':hover');
    pinned = false;
    if (showing) dismissed = true;
  };

  const togglePinned = (): void => {
    dismissed = false;
    pinned = !pinned;
  };
</script>

<svelte:window onpointerdown={closeWhenOutside} onkeydown={closeOnEscape} />

<span
  class="ring-cell"
  class:pinned
  class:dismissed
  bind:this={root}
  onpointerenter={() => (dismissed = false)}
  onfocusin={() => (dismissed = false)}
  onpointerleave={() => (dismissed = false)}
  onfocusout={(event) => {
    dismissed = false;
    const next = event.relatedTarget;
    if (!(next instanceof Node) || root?.contains(next) !== true) {
      pinned = false;
    }
  }}
  role="presentation"
>
  <button
    type="button"
    class="ring {size}"
    class:quiet
    aria-label={ring.label}
    data-ring={ring.state}
    onclick={togglePinned}
  >
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {#if ring.state === 'complete'}
        <circle class="solid" cx="16" cy="16" r="16" />
        <path class="check" d="m9.5 16.5 4.5 4.5 8.5-9.5" />
      {:else}
        <circle class="track" cx="16" cy="16" r="13.5" />
        {#each arcs as arc (arc.stage)}
          <circle
            class="arc {arc.stage}"
            data-stage={arc.stage}
            cx="16"
            cy="16"
            r="13.5"
            pathLength="100"
            stroke-dasharray={`${String(arc.share * 100)} ${String(100 - arc.share * 100)}`}
            stroke-dashoffset={-arc.offset * 100}
            transform="rotate(-90 16 16)"
          />
        {/each}
      {/if}
    </svg>
  </button>
  <span class="tip" role="tooltip" aria-hidden="true">
    {#if ring.headline !== null}
      <span class="line headline">{ring.headline}</span>
    {/if}
    {#each ring.lines as line (line.kind)}
      <span class="line" data-legend={line.kind}>
        <span class="swatch {line.kind}"></span>
        <b>{line.figure}</b>
        {line.label}
      </span>
    {/each}
  </span>
</span>

<style>
  .ring-cell {
    position: relative;
    display: flex;
    justify-content: center;
    width: 100%;
  }

  .ring {
    display: grid;
    place-items: center;
    width: 100%;
    height: 2rem;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: help;
  }

  .ring svg {
    display: block;
    width: var(--ring-size);
    height: var(--ring-size);
  }

  .ring.objective {
    --ring-size: 30px;
  }

  .ring.epic {
    --ring-size: 22px;
  }

  .track {
    fill: none;
    stroke: var(--line);
    stroke-width: 5;
  }

  .arc {
    fill: none;
    stroke-width: 5;
  }

  .arc.done {
    stroke: var(--ok);
  }

  .arc.review {
    stroke: var(--review);
  }

  .solid {
    fill: var(--ok);
  }

  .check {
    fill: none;
    stroke: var(--surface);
    stroke-width: 3.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .ring.quiet {
    opacity: 0.6;
  }

  .tip {
    position: absolute;
    z-index: var(--z-popover);
    right: calc(-1 * var(--space-1));
    bottom: calc(100% + var(--space-1));
    display: grid;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    box-shadow: var(--shadow-float);
    color: var(--ink);
    font-size: var(--font-size-sm);
    line-height: 1.7;
    pointer-events: none;
    visibility: hidden;
    white-space: nowrap;
  }

  .ring-cell:not(.dismissed):hover .tip,
  .ring-cell:not(.dismissed):has(.ring:focus-visible) .tip,
  .ring-cell.pinned .tip {
    visibility: visible;
  }

  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .headline {
    font-weight: var(--font-weight-semibold);
  }

  .line b {
    font-family: var(--font-mono);
    font-weight: var(--font-weight-semibold);
    font-variant-numeric: tabular-nums;
  }

  .swatch {
    flex: none;
    box-sizing: border-box;
    width: 0.5625rem;
    height: 0.5625rem;
    border-radius: 50%;
  }

  .swatch.done {
    background: var(--ok);
  }

  .swatch.review {
    background: var(--review);
  }

  .swatch.open {
    border: 1.5px solid var(--ink-muted);
    background: var(--line);
  }

  @media (width <= 30rem) {
    .ring {
      height: var(--touch-target);
    }

    .ring.objective {
      --ring-size: 26px;
    }

    .ring.epic {
      --ring-size: 20px;
    }
  }
</style>
