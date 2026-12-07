<script lang="ts">
  import { ContextMarkdown } from '#lib/questions/context-markdown.ts';
  import ContextInline from '#lib/questions-ui/ContextInline.svelte';

  /** The agent's context, which is untrusted Markdown, drawn from components so no markup it writes reaches the page. `plain` leaves out the padding and background, for a place that frames it itself. */
  let { source, plain = false }: { source: string; plain?: boolean } = $props();

  let blocks = $derived(ContextMarkdown.parse(source));
</script>

<div class="context" class:plain data-part="question-context">
  {#each blocks as block, index (index)}
    {#if block.kind === 'paragraph'}
      <p><ContextInline runs={block.children} /></p>
    {:else}
      <ul>
        {#each block.items as item, position (position)}
          <li><ContextInline runs={item} /></li>
        {/each}
      </ul>
    {/if}
  {/each}
</div>

<style>
  .context {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bg);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .context.plain {
    padding: 0;
    background: none;
  }

  ul {
    margin: 0;
    padding-left: var(--space-4);
  }
</style>
