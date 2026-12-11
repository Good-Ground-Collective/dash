<script lang="ts">
  import type { ContextInline } from '#lib/questions/context-markdown-types.ts';
  import Self from '#lib/questions-ui/ContextInline.svelte';

  let { runs }: { runs: readonly ContextInline[] } = $props();
</script>

{#each runs as run, index (index)}
  {#if run.kind === 'text'}
    {run.text}
  {:else if run.kind === 'code'}
    <code>{run.text}</code>
  {:else if run.kind === 'emphasis'}
    <em><Self runs={run.children} /></em>
  {:else if run.kind === 'strong'}
    <strong><Self runs={run.children} /></strong>
  {:else if run.kind === 'break'}
    <br />
  {:else}
    {run.text}{' '}<span class="address">({run.url})</span>
  {/if}
{/each}

<style>
  code {
    padding: 0 var(--space-1);
    border-radius: 4px;
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }

  .address {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }
</style>
