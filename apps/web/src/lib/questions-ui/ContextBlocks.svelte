<script lang="ts">
  import type { ContextBlock } from '#lib/questions/context-markdown-types.ts';
  import ContextInline from '#lib/questions-ui/ContextInline.svelte';

  /**
   * An agent's paragraphs, headings, lists and code blocks, spaced apart. Headings are styled
   * paragraphs with no heading role, so text from outside never joins the page's own heading
   * outline. `linked` makes web addresses in the blocks open when pressed. The `context-blocks`
   * data-part marks the block list; the objective profile e2e driver measures its children, so keep
   * that hook.
   */
  let {
    blocks,
    linked = false,
  }: { blocks: readonly ContextBlock[]; linked?: boolean } = $props();
</script>

<div class="blocks" data-part="context-blocks">
  {#each blocks as block, index (index)}
    {#if block.kind === 'paragraph'}
      <p><ContextInline runs={block.children} {linked} /></p>
    {:else if block.kind === 'heading'}
      <p class="heading">
        <ContextInline runs={block.children} {linked} />
      </p>
    {:else if block.kind === 'code-block'}
      <pre><code>{block.text}</code></pre>
    {:else if block.kind === 'task-list'}
      <ul class="tasks">
        {#each block.items as task, position (position)}
          <li class="task">
            <label>
              <input type="checkbox" checked={task.checked} disabled />
              <span><ContextInline runs={task.children} {linked} /></span>
            </label>
          </li>
        {/each}
      </ul>
    {:else if block.kind === 'list'}
      <ul>{@render entries(block.items)}</ul>
    {:else}
      <ol start={block.start}>{@render entries(block.items)}</ol>
    {/if}
  {/each}
</div>

{#snippet entries(items: Extract<ContextBlock, { kind: 'list' }>['items'])}
  {#each items as item, position (position)}
    <li><ContextInline runs={item} {linked} /></li>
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

  .heading {
    margin-top: var(--space-2);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .heading:first-child {
    margin-top: 0;
  }

  pre {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    overflow-x: auto;
    border-radius: var(--radius-control);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    overflow-wrap: normal;
    white-space: pre;
  }

  .tasks {
    padding-left: 0;
    list-style: none;
  }

  .task label {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
  }

  .tasks input {
    flex: none;
    margin: 0;
  }
</style>
