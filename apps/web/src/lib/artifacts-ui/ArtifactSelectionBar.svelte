<script lang="ts">
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';

  /** What a person can do with the text they selected in a document: its quote in plain text, and a button that starts a comment on it. It sits along the bottom edge of the frame it floats over, not beside the selection, so it never covers or fights the handles and menu the phone draws for a selection of its own. The quote comes from the agent's own page, so it is shown as text and never as markup. */
  let {
    quote,
    onbegin,
  }: {
    quote: string;
    onbegin: () => void;
  } = $props();
</script>

<div
  class="bar"
  role="group"
  aria-label={ArtifactsWording.SELECTED_PASSAGE}
  data-part="selection-bar"
>
  <span class="quote" data-part="selection-quote">“{quote}”</span>
  <button type="button" class="comment" onclick={onbegin}>
    {ArtifactsWording.COMMENT_ON_SELECTION}
  </button>
</div>

<style>
  .bar {
    position: absolute;
    inset: auto var(--space-2) var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--ink);
    box-shadow: var(--shadow-float);
    color: var(--surface);
    font-size: var(--font-size-sm);
  }

  .quote {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .comment {
    flex: none;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid currentcolor;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }
</style>
