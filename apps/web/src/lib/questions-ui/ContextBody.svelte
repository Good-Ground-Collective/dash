<script lang="ts">
  import { ContextMarkdown } from '#lib/questions/context-markdown.ts';
  import ContextBlocks from '#lib/questions-ui/ContextBlocks.svelte';

  /**
   * The agent's context, which is untrusted Markdown, drawn from components so no markup it writes
   * reaches the page. `plain` leaves out the padding and background, for a place that frames it
   * itself. `linked` makes its web addresses open when pressed.
   */
  let {
    source,
    plain = false,
    linked = false,
  }: { source: string; plain?: boolean; linked?: boolean } = $props();

  let blocks = $derived(ContextMarkdown.parse(source));
</script>

<div class="context" class:plain data-part="question-context">
  <ContextBlocks {blocks} {linked} />
</div>

<style>
  .context {
    padding: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg);
    font-size: var(--font-size-sm);
  }

  .context.plain {
    padding: 0;
    background: none;
  }
</style>
