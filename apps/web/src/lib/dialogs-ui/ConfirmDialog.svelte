<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { AlertDialog } from 'bits-ui';

  let {
    triggerLabel,
    triggerAriaLabel,
    title,
    description,
    confirmLabel,
    cancelLabel = 'Keep',
    confirmTone = 'danger',
    disabled,
    onConfirm,
    open = $bindable(false),
  }: {
    /** Absent when something else opens the dialog, such as a menu item, through `open`. */
    triggerLabel?: string;
    triggerAriaLabel?: string;
    title: string;
    description?: string;
    confirmLabel: string;
    cancelLabel?: string;
    confirmTone?: 'danger' | 'primary';
    disabled: boolean;
    onConfirm: () => void;
    open?: boolean;
  } = $props();

  /** A double click on the trigger can land its second click here, which must not confirm. */
  const confirm = (event: MouseEvent): void => {
    if (event.detail > 1) return;
    open = false;
    onConfirm();
  };
</script>

<AlertDialog.Root bind:open>
  {#if triggerLabel !== undefined}
    <AlertDialog.Trigger {disabled}>
      {#snippet child({ props })}
        <button
          {...props}
          class="auth-button quiet small"
          aria-label={triggerAriaLabel}
        >
          {triggerLabel}
        </button>
      {/snippet}
    </AlertDialog.Trigger>
  {/if}
  <AlertDialog.Portal>
    <AlertDialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </AlertDialog.Overlay>
    <AlertDialog.Content>
      {#snippet child({ props })}
        <div {...props} class="dialog">
          <AlertDialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps}>{title}</h2>
            {/snippet}
          </AlertDialog.Title>
          {#if description !== undefined}
            <AlertDialog.Description>
              {#snippet child({ props: descriptionProps })}
                <p {...descriptionProps}>{description}</p>
              {/snippet}
            </AlertDialog.Description>
          {/if}
          <div class="actions">
            <AlertDialog.Cancel>
              {#snippet child({ props: cancelProps })}
                <button {...cancelProps} class="auth-button quiet">
                  {cancelLabel}
                </button>
              {/snippet}
            </AlertDialog.Cancel>
            <AlertDialog.Action onclick={confirm}>
              {#snippet child({ props: actionProps })}
                <button
                  {...actionProps}
                  class="auth-button"
                  class:danger={confirmTone === 'danger'}
                >
                  {confirmLabel}
                </button>
              {/snippet}
            </AlertDialog.Action>
          </div>
        </div>
      {/snippet}
    </AlertDialog.Content>
  </AlertDialog.Portal>
</AlertDialog.Root>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .dialog {
    position: fixed;
    top: 20dvh;
    left: 50%;
    z-index: var(--z-popover);
    display: grid;
    gap: var(--space-3);
    width: min(26rem, calc(100vw - var(--space-6)));
    transform: translateX(-50%);
    padding: var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  p {
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
</style>
