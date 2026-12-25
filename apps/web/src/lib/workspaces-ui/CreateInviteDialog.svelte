<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { Dialog, RadioGroup } from 'bits-ui';
  import {
    type WorkspaceRole,
    workspaceRoleSchema,
  } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import { inviteWording } from '#lib/workspaces/invite-wording.ts';

  let {
    open = $bindable(false),
    busy,
    error,
    onCreate,
  }: {
    open: boolean;
    busy: boolean;
    error: string | null;
    onCreate: (role: WorkspaceRole) => void;
  } = $props();

  let role = $state<WorkspaceRole>('member');

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    onCreate(role);
  };

  $effect(() => {
    if (!open) role = 'member';
  });
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <button {...props} class="auth-button">Invite</button>
    {/snippet}
  </Dialog.Trigger>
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
              <h2 {...titleProps}>Invite</h2>
            {/snippet}
          </Dialog.Title>

          <form class="auth-form" onsubmit={submit}>
            <RadioGroup.Root
              class="invite-roles"
              aria-label="Role"
              value={role}
              onValueChange={(value) =>
                (role = workspaceRoleSchema.parse(value))}
            >
              {#each workspaceRoleSchema.options as option (option)}
                <RadioGroup.Item value={option}>
                  {#snippet child({ props: itemProps, checked })}
                    <button
                      {...itemProps}
                      type="button"
                      class="role"
                      class:checked
                    >
                      {inviteWording.role(option)}
                    </button>
                  {/snippet}
                </RadioGroup.Item>
              {/each}
            </RadioGroup.Root>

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
              <button class="auth-button" type="submit" disabled={busy}>
                Create link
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
  }

  :global(.invite-roles) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .role {
    min-height: var(--touch-target);
    padding: var(--space-3);
    font-weight: var(--font-weight-semibold);
    text-align: left;
    background: var(--bg);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .role.checked {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 var(--border-hairline) var(--ink);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
</style>
