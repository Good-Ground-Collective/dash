<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  /** A value Dash shows only once, with a button that copies it. It closes only by its button, so it isn't lost to a stray click or Escape. */
  let {
    value,
    title,
    fieldId,
    fieldLabel,
    copyLabel,
    copyFailed,
    doneLabel,
    description,
    footnote,
    onDone,
  }: {
    /** What is shown, or `null` while the dialog is closed. */
    value: string | null;
    title: string;
    fieldId: string;
    fieldLabel: string;
    copyLabel: string;
    copyFailed: string;
    doneLabel: string;
    description?: Snippet;
    footnote?: Snippet;
    onDone: () => void;
  } = $props();

  let copied = $state<'no' | 'yes' | 'failed'>('no');
  let field = $state<HTMLInputElement | null>(null);

  const copy = async (): Promise<void> => {
    if (value === null) return;
    try {
      await navigator.clipboard.writeText(value);
      copied = 'yes';
    } catch {
      copied = 'failed';
      field?.select();
    }
  };

  const close = (): void => {
    copied = 'no';
    onDone();
  };
</script>

<Dialog.Root
  open={value !== null}
  onOpenChange={(open) => {
    if (!open) close();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content
      interactOutsideBehavior="ignore"
      escapeKeydownBehavior="ignore"
    >
      {#snippet child({ props })}
        <div {...props} class="dialog">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps}>{title}</h2>
            {/snippet}
          </Dialog.Title>
          {#if description}
            <Dialog.Description>
              {#snippet child({ props: descriptionProps })}
                <div {...descriptionProps}>{@render description()}</div>
              {/snippet}
            </Dialog.Description>
          {/if}
          <div class="secret">
            <label class="visually-hidden" for={fieldId}>{fieldLabel}</label>
            <input
              id={fieldId}
              class="key"
              readonly
              bind:this={field}
              value={value ?? ''}
              onfocus={(event) => event.currentTarget.select()}
            />
            <button class="auth-button" type="button" onclick={copy}>
              {copied === 'yes' ? 'Copied' : copyLabel}
            </button>
          </div>
          {#if copied === 'failed'}
            <p class="hint" role="status">{copyFailed}</p>
          {/if}
          {@render footnote?.()}
          <div class="actions">
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button {...closeProps} class="auth-button quiet">
                  {doneLabel}
                </button>
              {/snippet}
            </Dialog.Close>
          </div>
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
    top: 18dvh;
    left: 50%;
    z-index: var(--z-popover);
    display: grid;
    gap: var(--space-3);
    width: min(34rem, calc(100vw - var(--space-6)));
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
  }

  p {
    color: var(--ink-muted);
  }

  .secret {
    display: flex;
    gap: var(--space-2);
  }

  .key {
    flex: 1;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
  }

  .hint {
    font-size: var(--font-size-sm);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
  }
</style>
