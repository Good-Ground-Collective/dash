<script lang="ts">
  import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';

  let { progress }: { progress: ObjectiveDetailProgress | null } = $props();

  const stageWords = {
    done: 'done',
    review: 'in review',
    doing: 'in progress',
    open: 'to do',
  };
</script>

<div class="meter" data-part="objective-progress">
  {#if progress === null}
    <p class="label muted">No progress yet</p>
  {:else}
    <p class="label">{progress.label}</p>
    <div class="bar" aria-hidden="true">
      {#each progress.segments as segment (segment.stage)}
        <span
          class="fill {segment.stage}"
          data-stage={segment.stage}
          style:width={`${segment.percent}%`}
        ></span>
      {/each}
    </div>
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

  .bar {
    display: flex;
    box-sizing: border-box;
    width: 100%;
    height: 0.75rem;
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }

  .fill {
    flex: none;
    height: 100%;
  }

  .fill.done,
  .key.done {
    background: var(--ok);
  }

  .fill.review,
  .key.review {
    background: var(--warn);
  }

  .fill.doing,
  .key.doing {
    background: repeating-linear-gradient(
      135deg,
      var(--ink-muted) 0 3px,
      var(--surface) 3px 6px
    );
  }

  .fill.open,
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
