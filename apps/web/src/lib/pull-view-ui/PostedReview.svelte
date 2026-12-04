<script lang="ts">
  import { PostedReviewLink } from '#lib/pull-view/posted-review-link.ts';

  let { url }: { url: string } = $props();

  const href = $derived(PostedReviewLink.href(url));
</script>

<p class="posted" role="status">
  Your review posted.
  {#if href !== null}
    <a {href} target="_blank" rel="noreferrer">
      Open on GitHub<span class="visually-hidden"> (opens GitHub)</span>
    </a>
  {/if}
</p>

<style>
  .posted {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    min-height: var(--touch-target);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: var(--ink);
  }
</style>
