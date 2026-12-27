<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { tick } from 'svelte';
  import type { GithubUnlinkOutcome } from '#lib/connections/connect-github-flow.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';

  /** The person's own linked GitHub account, and the way to unlink it. */
  let {
    login,
    unlink,
    onUnlinked,
  }: {
    login: string;
    unlink: () => Promise<GithubUnlinkOutcome>;
    onUnlinked: (props: { moveFocus: boolean }) => void;
  } = $props();

  let busy = $state(false);
  let problem = $state<string | null>(null);
  let line = $state<HTMLDivElement>();

  const run = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    problem = null;

    const outcome = await unlink();
    const moveFocus = focusIsUnclaimed();
    busy = false;
    if (outcome.kind === 'unlinked') {
      onUnlinked({ moveFocus });
      return;
    }
    problem =
      outcome.kind === 'problem'
        ? outcome.message
        : 'Your session ended. Sign in again to unlink GitHub.';
    if (moveFocus) await refocus();
  };

  /** False once the person has moved focus elsewhere. Read it before the answer changes the page. */
  const focusIsUnclaimed = (): boolean => {
    const focused = document.activeElement;
    return (
      focused === null ||
      focused === document.body ||
      line?.contains(focused) === true
    );
  };

  /** The dialog closes while the button is disabled, which leaves focus on the page's body. */
  const refocus = async (): Promise<void> => {
    await tick();
    line?.querySelector('button')?.focus();
  };
</script>

<div class="linked" data-part="github-link">
  <div class="row" bind:this={line}>
    <span class="pill">{login}</span>
    <ConfirmDialog
      triggerLabel="Unlink"
      triggerAriaLabel="Unlink GitHub account {login}"
      title="Unlink {login}?"
      confirmLabel="Unlink"
      disabled={busy}
      onConfirm={() => {
        void run();
      }}
    />
  </div>
  {#if problem !== null}
    <p class="auth-error" role="alert">{problem}</p>
  {/if}
</div>

<style>
  .linked {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .pill {
    min-width: 0;
    padding: var(--space-1) var(--space-3);
    overflow-wrap: anywhere;
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .row :global(button.auth-button.small) {
    flex: none;
    min-height: var(--touch-target);
  }
</style>
