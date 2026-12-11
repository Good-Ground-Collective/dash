<script lang="ts">
  import type { AgentNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
  import { getNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';

  let { item }: { item: AgentNeedsYouItem } = $props();

  const feed = getNeedsYouFeed();

  let dismissing = $state(false);
  let dismissFailed = $state(false);

  async function dismiss(): Promise<void> {
    dismissing = true;
    dismissFailed = false;
    try {
      await feed.dismiss(item);
    } catch {
      dismissFailed = true;
    } finally {
      dismissing = false;
    }
  }
</script>

<div class="dismissal">
  <button type="button" class="dismiss" disabled={dismissing} onclick={dismiss}>
    Dismiss
  </button>
  <p class="note">Clears it from Dash. Your agent isn’t answered.</p>
  {#if dismissFailed}
    <p class="failure" role="alert">
      Couldn’t dismiss this. It’s still here, so try again.
    </p>
  {/if}
</div>

<style>
  .dismissal {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
    margin-top: var(--space-1);
  }

  .dismiss {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .dismiss:hover:not(:disabled) {
    border-color: var(--ink-muted);
  }

  .dismiss:disabled {
    color: var(--ink-muted);
    cursor: progress;
  }

  .note {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .failure {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }
</style>
