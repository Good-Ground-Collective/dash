<script lang="ts">
  import type { Snippet } from 'svelte';
  import PageTitle from '#lib/shell/PageTitle.svelte';

  let {
    title,
    mark,
  }: {
    title: string;
    /** A solid icon drawn before the title, such as a tracker's mark. */
    mark?: Snippet;
  } = $props();
</script>

<PageTitle title={`${title} · Settings`} />

<h1 data-part="settings-title">
  {#if mark}
    <span data-part="settings-title-mark">{@render mark()}</span>
  {/if}
  {title}
</h1>

<style>
  h1 {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  [data-part='settings-title-mark'] {
    display: inline-flex;
    flex: none;
  }
</style>
