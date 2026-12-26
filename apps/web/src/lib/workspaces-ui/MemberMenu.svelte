<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import {
    type WorkspaceRole,
    workspaceRoleSchema,
  } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import { shellIconPaths } from '#lib/shell/shell-icon-paths.ts';
  import { inviteWording } from '#lib/workspaces/invite-wording.ts';

  let {
    name,
    role,
    canChangeRole,
    canRemove,
    busy,
    onChangeRole,
    onRemove,
  }: {
    name: string;
    role: WorkspaceRole;
    canChangeRole: boolean;
    canRemove: boolean;
    busy: boolean;
    onChangeRole: (role: WorkspaceRole) => void;
    onRemove: () => void;
  } = $props();

  const choose = (value: string): void => {
    const chosen = workspaceRoleSchema.parse(value);
    if (chosen !== role) onChangeRole(chosen);
  };
</script>

{#snippet icon(path: string, part: string)}
  <svg class={part} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d={path} />
  </svg>
{/snippet}

<DropdownMenu.Root>
  <DropdownMenu.Trigger disabled={busy}>
    {#snippet child({ props })}
      <button
        {...props}
        class="member-menu-trigger"
        type="button"
        aria-label={`Actions for ${name}`}
      >
        {@render icon(shellIconPaths.more, 'more')}
      </button>
    {/snippet}
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8}>
      {#snippet child({ wrapperProps, props })}
        <div {...wrapperProps}>
          <div {...props} class="member-menu">
            {#if canChangeRole}
              <DropdownMenu.RadioGroup value={role} onValueChange={choose}>
                <DropdownMenu.GroupHeading class="member-menu-heading">
                  Change role
                </DropdownMenu.GroupHeading>
                {#each workspaceRoleSchema.options as option (option)}
                  <DropdownMenu.RadioItem value={option}>
                    {#snippet child({ props: itemProps, checked })}
                      <div {...itemProps} class="item">
                        {inviteWording.role(option)}
                        {#if checked}
                          {@render icon(shellIconPaths.check, 'check')}
                        {/if}
                      </div>
                    {/snippet}
                  </DropdownMenu.RadioItem>
                {/each}
              </DropdownMenu.RadioGroup>
            {/if}
            {#if canRemove}
              <DropdownMenu.Item onSelect={onRemove}>
                {#snippet child({ props: itemProps })}
                  <div {...itemProps} class="item danger">Remove</div>
                {/snippet}
              </DropdownMenu.Item>
            {/if}
          </div>
        </div>
      {/snippet}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>

<style>
  .member-menu-trigger {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink-muted);
    cursor: pointer;
  }

  .member-menu-trigger:hover,
  .member-menu-trigger[data-state='open'] {
    background: var(--faint);
    color: var(--ink);
  }

  .more {
    width: 1.25rem;
    height: 1.25rem;
  }

  .check {
    flex: none;
    width: 0.875rem;
    height: 0.875rem;
  }

  .member-menu {
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    width: 12rem;
    padding: 0.375rem;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .member-menu:focus-visible {
    outline: none;
  }

  :global(.member-menu-heading) {
    padding: var(--space-1) var(--space-3);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    cursor: pointer;
    user-select: none;
  }

  .item[data-highlighted] {
    background: var(--faint);
  }

  .danger {
    color: var(--bad);
  }
</style>
