<script lang="ts">
  import type { DetailProgressSegment } from '#lib/objectives/objective-detail.ts';

  /** Progress as one bar of done, in review, in progress and to do, as tall as `--bar-height`. */
  let { segments }: { segments: DetailProgressSegment[] } = $props();
</script>

<span class="bar" aria-hidden="true">
  {#each segments as segment (segment.stage)}
    <span
      class="fill {segment.stage}"
      data-stage={segment.stage}
      style:width={`${segment.percent}%`}
    ></span>
  {/each}
</span>

<style>
  .bar {
    display: flex;
    box-sizing: border-box;
    width: 100%;
    height: var(--bar-height, 0.75rem);
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }

  .fill {
    flex: none;
    height: 100%;
  }

  .fill.done {
    background: var(--ok);
  }

  .fill.review {
    background: var(--warn);
  }

  .fill.doing {
    background: repeating-linear-gradient(
      135deg,
      var(--ink-muted) 0 3px,
      var(--surface) 3px 6px
    );
  }

  .fill.open {
    background: var(--faint);
  }
</style>
