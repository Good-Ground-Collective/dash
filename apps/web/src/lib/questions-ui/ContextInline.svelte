<script lang="ts">
  import type { ContextInline } from '#lib/questions/context-markdown-types.ts';
  import { ContextLinks } from '#lib/questions/context-links.ts';
  import Self from '#lib/questions-ui/ContextInline.svelte';

  let {
    runs,
    linked = false,
  }: {
    runs: readonly ContextInline[];
    /**
     * Whether a web address opens when pressed. The address stays in view beside the link either
     * way.
     */
    linked?: boolean;
  } = $props();
</script>

{#each runs as run, index (index)}
  {#if run.kind === 'text'}
    {run.text}
  {:else if run.kind === 'code'}
    <code>{run.text}</code>
  {:else if run.kind === 'emphasis'}
    <em><Self runs={run.children} {linked} /></em>
  {:else if run.kind === 'strong'}
    <strong><Self runs={run.children} {linked} /></strong>
  {:else if run.kind === 'break'}
    <br />
  {:else if linked && ContextLinks.opens(run.url)}
    <a href={run.url} target="_blank" rel="external noopener noreferrer">
      {run.text}
    </a>{' '}<span class="address">({run.url})</span>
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

  a {
    color: inherit;
    text-decoration: underline;
  }

  .address {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }
</style>
