<script lang="ts">
  let { onDismiss, note }: { onDismiss: () => Promise<void>; note?: string } =
    $props();

  let dismissing = $state(false);
  let dismissFailed = $state(false);

  async function dismiss(): Promise<void> {
    dismissing = true;
    dismissFailed = false;
    try {
      await onDismiss();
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
  {#if note !== undefined}
    <p class="note">{note}</p>
  {/if}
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

  @media (width < 40rem) {
    .dismissal {
      justify-items: end;
      margin-top: calc(var(--touch-target) / 2);
    }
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
