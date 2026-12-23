<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';

  let { title }: { title: string } = $props();
</script>

<PageTitle title={`${title} · Settings`} />

<h1>{title}</h1>

<style>
  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }
</style>
