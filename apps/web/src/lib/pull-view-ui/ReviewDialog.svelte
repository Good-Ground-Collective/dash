<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { Dialog } from 'bits-ui';

  let {
    open = $bindable(false),
    body = $bindable(''),
    title,
    postsAs,
    bodyRequired,
    busy,
    locked,
    frozen,
    error,
    confirmLabel,
    onConfirm,
  }: {
    open: boolean;
    /** What the person typed. Kept when the dialog closes, so a refusal does not cost them their words. */
    body: string;
    /** Such as “Approve acme-labs/api #405?”. */
    title: string;
    /** Such as “Posts as @ada-example”, or `null` when the login is not known. */
    postsAs: string | null;
    bodyRequired: boolean;
    busy: boolean;
    /** True once the outcome of the last post is unknown, so nothing more is sent from this dialog. */
    locked: boolean;
    /** True while the same review may be sent again only as it was, so the text cannot change. */
    frozen: boolean;
    /** Why the last post failed. The dialog stays open with what was typed. */
    error: string | null;
    confirmLabel: string;
    /** Gets the text as typed; blank is for the caller to judge. */
    onConfirm: (body: string) => void;
  } = $props();

  const blocked = $derived(
    busy || locked || (bodyRequired && body.trim() === ''),
  );

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (blocked) return;
    onConfirm(body);
  };

  const keepOpenWhileBusy = (event: Event): void => {
    if (busy) event.preventDefault();
  };
</script>

<Dialog.Root bind:open>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content
      onEscapeKeydown={keepOpenWhileBusy}
      onInteractOutside={keepOpenWhileBusy}
    >
      {#snippet child({ props })}
        <div {...props} class="dialog">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps}>{title}</h2>
            {/snippet}
          </Dialog.Title>
          <Dialog.Description>
            {#snippet child({ props: descriptionProps })}
              <p class="muted" {...descriptionProps}>
                {postsAs ?? 'Dash posts this review as you.'}
              </p>
            {/snippet}
          </Dialog.Description>

          <form class="auth-form" onsubmit={submit}>
            <div class="auth-field">
              <label for="review-body">
                Review comment{bodyRequired ? '' : ' (optional)'}
              </label>
              <textarea
                id="review-body"
                bind:value={body}
                readonly={frozen}
                maxlength="65536"
                rows="6"></textarea>
            </div>

            {#if error}
              <p class="auth-error alert" role="alert">{error}</p>
            {/if}
            <div class="actions">
              <Dialog.Close>
                {#snippet child({ props: closeProps })}
                  <button
                    {...closeProps}
                    type="button"
                    class="auth-button quiet"
                    disabled={busy}
                  >
                    Cancel
                  </button>
                {/snippet}
              </Dialog.Close>
              <button class="auth-button" type="submit" disabled={blocked}>
                {confirmLabel}
              </button>
            </div>
          </form>
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: var(--z-popover);
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-3);
    width: min(32rem, calc(100vw - var(--space-6)));
    max-height: calc(100dvh - var(--space-6));
    overflow-y: auto;
    transform: translate(-50%, -50%);
    padding: var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  h2,
  .alert {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
</style>
