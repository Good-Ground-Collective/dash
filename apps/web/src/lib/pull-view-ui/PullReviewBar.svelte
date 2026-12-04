<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type {
    PullReviewAction,
    PullReviewKind,
  } from '#lib/pull-view/pull-review-actions.ts';

  let {
    actions,
    onOpen,
  }: {
    actions: PullReviewAction[];
    onOpen: (kind: PullReviewKind) => void;
  } = $props();
</script>

<div class="bar" role="group" aria-label="Review">
  {#each actions as action (action.kind)}
    <div class="action">
      <button
        type="button"
        class="auth-button small"
        class:quiet={action.kind !== 'approve'}
        disabled={!action.enabled}
        aria-describedby={action.enabled
          ? undefined
          : `review-${action.kind}-reason`}
        onclick={() => onOpen(action.kind)}
      >
        {action.label}
      </button>
      {#if action.reason !== null}
        <p id={`review-${action.kind}-reason`} class="reason">
          {action.reason}
        </p>
      {/if}
    </div>
  {/each}
</div>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-3);
    min-width: 0;
  }

  .action {
    display: grid;
    gap: var(--space-1);
    justify-items: start;
    min-width: 0;
    max-width: 100%;
  }

  .reason {
    max-width: 24rem;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
