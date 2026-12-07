<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ArtifactCommentPlacement } from '#lib/artifacts/artifact-comment-placement.ts';
  import type { PagePixels } from '#lib/artifacts/artifact-comment-placement.ts';

  /** A panel beside the element a person picked on a desktop screen, placed from the element's box and where its frame is on the page. It floats over the page without taking focus away from the form inside it. */
  let {
    frame,
    box,
    children,
  }: {
    frame: PagePixels;
    box: { x: number; y: number; width: number; height: number };
    children: Snippet;
  } = $props();

  let viewport = $state({ width: 0, height: 0 });

  let at = $derived(
    ArtifactCommentPlacement.of({
      frame,
      box,
      window: viewport,
    }),
  );
</script>

<svelte:window
  bind:innerWidth={viewport.width}
  bind:innerHeight={viewport.height}
/>

<div
  class="popover"
  role="group"
  data-part="comment-popover"
  style:left="{at.left}px"
  style:top="{at.top}px"
  style:width="{ArtifactCommentPlacement.PANEL_WIDTH}px"
>
  {@render children()}
</div>

<style>
  .popover {
    position: fixed;
    z-index: var(--z-popover);
    max-height: calc(100dvh - 2 * var(--space-3));
    padding: var(--space-3);
    overflow-y: auto;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }
</style>
