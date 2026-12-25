<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';
  import ObjectiveStageBar from '#lib/objectives-ui/ObjectiveStageBar.svelte';

  let {
    progress,
    aside,
  }: {
    progress: ObjectiveDetailProgress | null;
    /** What sits opposite the “X of Y done” line. */
    aside?: Snippet;
  } = $props();

  const stageWords = {
    done: 'done',
    review: 'in review',
    doing: 'in progress',
    open: 'to do',
  };
</script>

<div class="meter" data-part="objective-progress">
  <div class="head">
    {#if progress === null}
      <p class="label muted">No progress yet</p>
    {:else}
      <p class="label">{progress.label}</p>
    {/if}
    {@render aside?.()}
  </div>
  {#if progress !== null}
    <ObjectiveStageBar segments={progress.segments} />
    {#if !progress.fromDash}
      <ul class="legend" aria-label="Tickets by state">
        {#each progress.segments as segment (segment.stage)}
          <li>
            <span class="key {segment.stage}" aria-hidden="true"></span>
            {segment.count}
            {stageWords[segment.stage]}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .meter {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .key.done {
    background: var(--ok);
  }

  .key.review {
    background: var(--warn);
  }

  .key.doing {
    background: repeating-linear-gradient(
      135deg,
      var(--ink-muted) 0 3px,
      var(--surface) 3px 6px
    );
  }

  .key.open {
    background: var(--faint);
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .legend li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-variant-numeric: tabular-nums;
  }

  .key {
    flex: none;
    box-sizing: border-box;
    width: 0.625rem;
    height: 0.625rem;
    border: var(--border-divider) solid var(--ink-muted);
    border-radius: var(--radius-pill);
  }
</style>
