<script lang="ts">
  import type { ObjectiveProgressView } from '#lib/objectives/objective-rows.ts';

  let {
    progress,
    quiet = false,
  }: { progress: ObjectiveProgressView | null; quiet?: boolean } = $props();
</script>

<span class="progress" class:quiet>
  {#if progress === null}
    <span class="label muted">No progress yet</span>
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
    <span class="label" class:dash={progress.fromDash}>
      {progress.label}{#if progress.fromDash}<span class="visually-hidden">
          , set in Dash
        </span>{/if}
    </span>
  {/if}
</span>

<style>
  .progress {
    display: inline-grid;
    grid-template-columns: 4rem 15ch;
    align-items: center;
    gap: var(--space-2);
    min-height: 2.4em;
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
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
    background: var(--warn);
  }

  .segment.doing {
    background: var(--ink-muted);
  }

  .label {
    font-variant-numeric: tabular-nums;
    text-align: right;
    line-height: 1.2;
    text-wrap: balance;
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

  .progress.quiet .label {
    color: var(--ink-muted);
  }

  .muted {
    grid-column: 1 / -1;
    font-family: var(--font-body);
    color: var(--ink-muted);
    text-align: left;
  }

  .dash {
    text-decoration: underline dashed var(--ink-muted);
    text-underline-offset: 3px;
  }
</style>
