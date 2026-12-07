<script lang="ts">
  import { Checkbox, Dialog } from 'bits-ui';
  import {
    type SelectableApiKeyScope,
    selectableApiKeyScopeSchema,
    serviceAccountStartingScopes,
    type ServiceAccount,
    type ServiceAccountEdit,
  } from '#lib/api/service-account-contracts.ts';
  import HuePicker from '#lib/service-accounts-ui/HuePicker.svelte';
  import ScopePicker from '#lib/service-accounts-ui/ScopePicker.svelte';
  import { serviceAccountWording } from '#lib/service-accounts/service-account-wording.ts';
  import type { CharacterHue } from '#lib/theme/character-hue.ts';

  let {
    account,
    busy,
    error,
    onSave,
    onClose,
  }: {
    /** The account being edited, or `null` while the dialog is closed. */
    account: ServiceAccount | null;
    busy: boolean;
    /** Why Mission Control refused the last save. The dialog stays open with what was typed. */
    error: string | null;
    onSave: (edit: ServiceAccountEdit) => void;
    onClose: () => void;
  } = $props();

  let name = $state('');
  let description = $state('');
  let hue = $state<CharacterHue>('neutral');
  let scopes = $state<string[]>([]);
  let becomesService = $state(false);

  /** The selection just before "Make this a service account" was ticked, so unticking gives back what was chosen. */
  let scopesBeforeService = $state<string[]>([]);

  const chooseService = (checked: boolean): void => {
    if (checked) scopesBeforeService = [...scopes];
    becomesService = checked;
    scopes = [
      ...(checked ? serviceAccountStartingScopes : scopesBeforeService),
    ];
  };

  let chosenScopes: SelectableApiKeyScope[] = $derived(
    selectableApiKeyScopeSchema.options.filter((scope) =>
      scopes.includes(scope),
    ),
  );

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (account === null) return;
    onSave({
      serviceAccountId: account.id,
      ...(becomesService ? { kind: 'service' as const } : {}),
      name: name.trim(),
      description: description.trim(),
      hue,
      scopes: chosenScopes,
    });
  };

  $effect(() => {
    if (account === null) return;
    name = account.name;
    description = account.description;
    hue = account.hue;
    scopes = [...account.scopes];
    scopesBeforeService = [];
    becomesService = false;
  });
</script>

<Dialog.Root
  open={account !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content>
      {#snippet child({ props })}
        <div {...props} class="dialog">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps}>Edit service account</h2>
            {/snippet}
          </Dialog.Title>
          <Dialog.Description>
            {#snippet child({ props: descriptionProps })}
              <p class="muted" {...descriptionProps}>
                Its existing keys follow the new scopes at once. No key is
                replaced.
              </p>
            {/snippet}
          </Dialog.Description>

          <form class="auth-form" onsubmit={submit}>
            {#if account !== null}
              <dl class="kind">
                <dt>Kind</dt>
                <dd>
                  {serviceAccountWording.kindLabel(
                    becomesService ? 'service' : account.kind,
                  )}
                  {#if !becomesService && serviceAccountWording.identifier(account) !== null}
                    <span class="muted">
                      · {serviceAccountWording.identifier(account)}
                    </span>
                  {/if}
                </dd>
              </dl>
            {/if}
            <div class="auth-field">
              <label for="edit-account-name">Name</label>
              <input
                id="edit-account-name"
                bind:value={name}
                maxlength="100"
                required
              />
            </div>
            <div class="auth-field">
              <label for="edit-account-description">What it’s for</label>
              <input
                id="edit-account-description"
                bind:value={description}
                maxlength="500"
                required
              />
            </div>

            <HuePicker bind:value={hue} />
            <ScopePicker bind:value={scopes} />

            {#if account?.kind === 'bench'}
              <label class="convert">
                <Checkbox.Root
                  checked={becomesService}
                  onCheckedChange={chooseService}
                >
                  {#snippet child({ props: boxProps, checked })}
                    <button
                      {...boxProps}
                      type="button"
                      class="box"
                      class:checked
                    >
                      {#if checked}
                        <svg viewBox="0 0 16 16" aria-hidden="true">
                          <path
                            d="M3.5 8.5l3 3 6-7"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          />
                        </svg>
                      {/if}
                    </button>
                  {/snippet}
                </Checkbox.Root>
                <span>
                  <span class="convert-label">Make this a service account</span>
                  <span class="convert-detail">
                    For infrastructure, not a machine. It leaves the sidebar and
                    the bench list, and its keys keep working. This can’t be
                    undone.
                  </span>
                </span>
              </label>
            {/if}

            {#if error}
              <p class="auth-error" role="alert">{error}</p>
            {/if}
            <div class="actions">
              <Dialog.Close>
                {#snippet child({ props: closeProps })}
                  <button
                    {...closeProps}
                    type="button"
                    class="auth-button quiet"
                  >
                    Cancel
                  </button>
                {/snippet}
              </Dialog.Close>
              <button
                class="auth-button"
                type="submit"
                disabled={busy || chosenScopes.length === 0}
              >
                Save changes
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
    gap: var(--space-3);
    width: min(34rem, calc(100vw - var(--space-6)));
    max-height: calc(100dvh - var(--space-6));
    overflow-y: auto;
    transform: translate(-50%, -50%);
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

  .muted {
    color: var(--ink-muted);
  }

  .kind {
    display: grid;
    gap: var(--space-1);
  }

  .kind dt {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .kind dd {
    margin: 0;
    overflow-wrap: anywhere;
  }

  .convert {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .convert > span {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .convert-label {
    font-weight: var(--font-weight-medium);
  }

  .convert-detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .box {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: var(--border-hairline);
    padding: 0;
    background: var(--bg);
    border: var(--border-hairline) solid var(--line);
    border-radius: calc(var(--radius-control) / 2);
    cursor: pointer;
  }

  .box.checked {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--bg);
  }

  .box svg {
    width: 0.875rem;
    height: 0.875rem;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }

  @media (width < 40rem) {
    .dialog {
      inset: 0;
      width: 100%;
      max-height: none;
      height: 100dvh;
      transform: none;
      border: 0;
      border-radius: 0;
    }

    .actions {
      position: sticky;
      bottom: 0;
      margin-inline: calc(var(--space-5) * -1);
      padding: var(--space-3) var(--space-5);
      background: var(--surface);
      border-top: var(--border-divider) solid var(--line-divider);
    }

    .actions .auth-button {
      flex: 1;
    }
  }
</style>
