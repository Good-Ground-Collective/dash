<script lang="ts">
  import type { ObjectiveProgressView } from '#lib/objectives/objective-rows.ts';

  let {
    progress,
    quiet = false,
    focusable = false,
  }: {
    progress: ObjectiveProgressView | null;
    quiet?: boolean;
    focusable?: boolean;
  } = $props();
</script>

<span class="progress" class:quiet>
  {#if progress === null}
    <span class="plain muted">No progress yet</span>
  {:else}
    <span class="track" aria-hidden="true">
      {#each progress.segments as segment (segment.stage)}
        <span
          class="segment {segment.stage}"
          data-stage={segment.stage}
          style:width={`${segment.percent}%`}
        ></span>
      {/each}
    </span>
    {#if progress.counts.length === 0}
      <span class="plain" class:dash={progress.fromDash}>
        {progress.label}{#if progress.fromDash}<span class="visually-hidden">
            , set in Dash
          </span>{/if}
      </span>
    {:else}
      <span class="group">
        <!-- svelte-ignore a11y_no_noninteractive_tabindex: keyboard users need a tab stop on the counts to reach the tooltip -->
        <span
          class="counts"
          role="img"
          aria-label={progress.label}
          tabindex={focusable ? 0 : undefined}
        >
          {#each progress.counts as count (count.kind)}
            <span class="count" data-count={count.kind}>
              <span class="dot {count.kind}" aria-hidden="true"></span>
              {count.text}
            </span>
          {/each}
        </span>
        <span class="tip" aria-hidden="true">{progress.label}</span>
      </span>
    {/if}
  {/if}
</span>

<style>
  .progress {
    display: inline-grid;
    grid-template-columns: 4rem 15ch;
    align-items: center;
    gap: var(--space-2);
    min-height: 1.5rem;
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    white-space: nowrap;
  }

  .track {
    display: flex;
    width: 4rem;
    height: 0.375rem;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: var(--faint);
  }

  .segment {
    flex: none;
    height: 100%;
  }

  .segment.done {
    background: var(--ok);
  }

  .segment.review {
    background: var(--review);
  }

  .segment.doing {
    background: var(--ink-muted);
  }

  .group {
    position: relative;
    display: flex;
  }

  .counts {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }

  .count {
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
  }

  .dot {
    flex: none;
    box-sizing: border-box;
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
  }

  .dot.done {
    background: var(--ok);
  }

  .dot.review {
    background: var(--review);
  }

  .dot.open {
    border: 1.5px solid var(--ink-muted);
  }

  .tip {
    position: absolute;
    z-index: var(--z-popover);
    bottom: calc(100% + var(--space-1));
    left: 0;
    padding: var(--space-1) var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    pointer-events: none;
    visibility: hidden;
  }

  .group:hover .tip,
  .group:focus-within .tip,
  :global(.toggle:focus-visible) .tip {
    visibility: visible;
  }

  .progress.quiet .segment {
    background: var(--ink-muted);
  }

  .progress.quiet .segment.review {
    opacity: 0.65;
  }

  .progress.quiet .segment.doing {
    opacity: 0.35;
  }

  .progress.quiet .counts {
    color: var(--ink-muted);
  }

  .progress.quiet .dot.done,
  .progress.quiet .dot.review {
    background: var(--ink-muted);
  }

  .plain {
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }

  .muted {
    grid-column: 1 / -1;
    font-family: var(--font-body);
    color: var(--ink-muted);
  }

  .progress.quiet .plain {
    color: var(--ink-muted);
  }

  .dash {
    text-decoration: underline dashed var(--ink-muted);
    text-underline-offset: 3px;
  }
</style>
