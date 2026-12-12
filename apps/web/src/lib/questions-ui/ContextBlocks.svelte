<script lang="ts">
  import type { ContextBlock } from '#lib/questions/context-markdown-types.ts';
  import ContextInline from '#lib/questions-ui/ContextInline.svelte';

  /** An agent's paragraphs and lists, spaced apart. The `context-blocks` data-part marks the block list; the collapsed objective description measures its children to clamp to six lines, so keep that hook and the direct-child structure. */
  let { blocks }: { blocks: readonly ContextBlock[] } = $props();
</script>

<div class="blocks" data-part="context-blocks">
  {#each blocks as block, index (index)}
    {#if block.kind === 'paragraph'}
      <p><ContextInline runs={block.children} /></p>
    {:else if block.kind === 'list'}
      <ul>{@render entries(block.items)}</ul>
    {:else}
      <ol start={block.start}>{@render entries(block.items)}</ol>
    {/if}
  {/each}
</div>

{#snippet entries(items: Extract<ContextBlock, { kind: 'list' }>['items'])}
  {#each items as item, position (position)}
    <li><ContextInline runs={item} /></li>
  {/each}
{/snippet}

<style>
  .blocks {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    overflow-wrap: anywhere;
  }

  ul,
  ol {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding-left: var(--space-4);
  }
</style>
