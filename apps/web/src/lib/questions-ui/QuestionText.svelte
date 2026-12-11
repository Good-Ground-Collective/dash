<script lang="ts">
  import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';
  import ContextBlocks from '#lib/questions-ui/ContextBlocks.svelte';
  import ContextInline from '#lib/questions-ui/ContextInline.svelte';

  /** An agent's question, which is untrusted Markdown: the line that asks stands out, and any detail reads as text under it. */
  let {
    source,
    struck = false,
    compact = false,
  }: {
    source: string;
    struck?: boolean;
    /** Whether the question is drawn small, for a place short of room. */
    compact?: boolean;
  } = $props();

  let text = $derived(QuestionMarkdown.read(source));
</script>

<div
  class="question-text"
  class:compact
  data-part="question-text"
  data-struck={struck}
>
  {#if text.lead !== null}
    <p class="lead"><ContextInline runs={text.lead} /></p>
  {/if}
  {#if text.body.length > 0}
    <ContextBlocks blocks={text.body} />
  {/if}
</div>

<style>
  .question-text {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    font-size: var(--font-size-md);
    overflow-wrap: anywhere;
  }

  .lead {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .compact,
  .compact .lead {
    font-size: var(--font-size-sm);
  }

  .question-text[data-struck='true'] {
    color: var(--ink-muted);
    text-decoration: line-through;
  }
</style>
