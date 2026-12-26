<script lang="ts">
  import { Dialog, DropdownMenu, mergeProps } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import { afterNavigate } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
  import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
  import { shellIconPaths } from '#lib/shell/shell-icon-paths.ts';
  import SidebarName from '#lib/shell/sidebar/SidebarName.svelte';
  import { SwitchTarget } from '#lib/shell/switch-target.ts';

  let {
    workspaces,
    iconOnly,
  }: {
    workspaces: MyWorkspaces;
    /** Whether only the workspace's initial shows, so its name is offered in a tooltip. */
    iconOnly: boolean;
  } = $props();

  const phone = new MediaQuery('width < 40rem');
  let menuOpen = $state(false);
  let sheetOpen = $state(false);
  let switching = $state(false);
  let failed = $state(false);

  const active = $derived(
    workspaces.workspaces.find(({ id }) => id === workspaces.activeWorkspaceId),
  );
  const name = $derived(active?.name ?? 'Workspaces');
  const initial = $derived((Array.from(name.trim())[0] ?? '').toUpperCase());

  afterNavigate(() => {
    sheetOpen = false;
  });

  $effect(() => {
    if (!phone.current) sheetOpen = false;
  });

  /** A full page load, so nothing the tab holds for the old workspace stays on screen. */
  const choose = async (workspaceId: string): Promise<void> => {
    if (workspaceId === workspaces.activeWorkspaceId) {
      sheetOpen = false;
      return;
    }
    if (switching) return;
    switching = true;
    failed = false;

    try {
      await HttpWorkspaces.inBrowser({ baseUrl: API_BASE_URL }).switchTo(
        workspaceId,
      );
      window.location.assign(SwitchTarget.of(window.location.pathname));
    } catch (error) {
      console.warn(
        `Mission Control did not switch workspace: ${String(error)}`,
      );
      switching = false;
      failed = true;
    }
  };

  /** The back/forward cache restores a document left by a switch as it was, on the old workspace. */
  const reloadIfRestored = ({ persisted }: PageTransitionEvent): void => {
    if (persisted && switching) window.location.reload();
  };
</script>

<svelte:window onpageshow={reloadIfRestored} />

{#snippet icon(path: string, part: string)}
  <svg class={part} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fill-rule="evenodd" d={path} />
  </svg>
{/snippet}

{#snippet trigger(props: Record<string, unknown>)}
  <button
    {...props}
    class="workspace-trigger"
    type="button"
    aria-label={active ? `Workspace, ${active.name}` : name}
  >
    <span class="tile" aria-hidden="true">{initial}</span>
    <span class="workspace-name sidebar-name">{name}</span>
    {@render icon(shellIconPaths.chevron, 'chevron')}
  </button>
{/snippet}

{#snippet failure()}
  {#if failed}
    <p class="failure" role="alert">Couldn’t switch workspace.</p>
  {/if}
{/snippet}

{#if phone.current}
  <Dialog.Root
    bind:open={sheetOpen}
    onOpenChange={() => {
      failed = false;
    }}
  >
    <SidebarName {name} tooltip={false}>
      {#snippet children(tooltipProps)}
        <Dialog.Trigger>
          {#snippet child({ props })}
            {@render trigger(mergeProps(tooltipProps, props))}
          {/snippet}
        </Dialog.Trigger>
      {/snippet}
    </SidebarName>
    <Dialog.Portal>
      <Dialog.Overlay class="workspace-scrim" />
      <Dialog.Content>
        {#snippet child({ props })}
          <div {...props} class="workspace-sheet">
            <span class="grab" aria-hidden="true"></span>
            <Dialog.Title>
              {#snippet child({ props: titleProps })}
                <span {...titleProps} class="heading">Workspaces</span>
              {/snippet}
            </Dialog.Title>
            {#each workspaces.workspaces as workspace (workspace.id)}
              <button
                class="row sheet-row"
                type="button"
                aria-current={workspace.id === active?.id ? 'true' : undefined}
                onclick={() => choose(workspace.id)}
              >
                <span class="row-name">{workspace.name}</span>
                {#if workspace.id === active?.id}
                  {@render icon(shellIconPaths.check, 'check')}
                {/if}
              </button>
            {/each}
            {@render failure()}
            <a class="row sheet-row new" href="/settings/workspace/new">
              New workspace
            </a>
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{:else}
  <DropdownMenu.Root
    bind:open={menuOpen}
    onOpenChange={() => {
      failed = false;
    }}
  >
    <SidebarName {name} tooltip={iconOnly && !menuOpen}>
      {#snippet children(tooltipProps)}
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            {@render trigger(mergeProps(tooltipProps, props))}
          {/snippet}
        </DropdownMenu.Trigger>
      {/snippet}
    </SidebarName>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
      >
        {#snippet child({ wrapperProps, props })}
          <div {...wrapperProps}>
            <div {...props} class="workspace-menu">
              <DropdownMenu.Group aria-label="Workspaces">
                {#each workspaces.workspaces as workspace (workspace.id)}
                  <DropdownMenu.Item
                    closeOnSelect={workspace.id === active?.id}
                    onSelect={() => choose(workspace.id)}
                  >
                    {#snippet child({ props: itemProps })}
                      <div
                        {...itemProps}
                        class="row menu-row"
                        aria-current={workspace.id === active?.id
                          ? 'true'
                          : undefined}
                      >
                        <span class="row-name">{workspace.name}</span>
                        {#if workspace.id === active?.id}
                          {@render icon(shellIconPaths.check, 'check')}
                        {/if}
                      </div>
                    {/snippet}
                  </DropdownMenu.Item>
                {/each}
              </DropdownMenu.Group>
              {@render failure()}
              <DropdownMenu.Separator class="workspace-divider" />
              <DropdownMenu.Item>
                {#snippet child({ props: itemProps })}
                  <a
                    {...itemProps}
                    class="row menu-row new"
                    href="/settings/workspace/new"
                  >
                    New workspace
                  </a>
                {/snippet}
              </DropdownMenu.Item>
            </div>
          </div>
        {/snippet}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{/if}

<style>
  .workspace-trigger {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    max-width: 14rem;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    font-family: var(--font-display);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
    cursor: pointer;
  }

  .workspace-name,
  .row-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tile {
    display: none;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
  }

  .chevron,
  .check {
    flex: none;
    width: 0.875rem;
    height: 0.875rem;
  }

  .chevron {
    color: var(--ink-muted);
  }

  @media (width >= 73rem) {
    .workspace-trigger {
      position: relative;
      flex: none;
      max-width: none;
      margin-bottom: var(--space-2);
      overflow: hidden;
      padding-inline: calc((var(--touch-target) - 2rem) / 2);
    }

    .workspace-trigger:hover,
    .workspace-trigger[data-state='open'] {
      background: var(--faint);
    }

    :global(.shell[data-sidebar='collapsed']) .tile {
      display: grid;
    }

    :global(.shell[data-sidebar='collapsed']) .chevron {
      display: none;
    }
  }

  @media (width < 40rem) {
    .workspace-trigger {
      max-width: min(14rem, calc(100vw - 10.5rem));
    }
  }

  .workspace-menu {
    position: relative;
    z-index: 30;
    width: 15rem;
    max-height: var(--bits-dropdown-menu-content-available-height);
    overflow-y: auto;
    padding: 0.375rem;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .workspace-menu:focus-visible {
    outline: none;
  }

  .row {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    color: var(--ink);
    cursor: pointer;
    user-select: none;
  }

  .row[aria-current='true'] {
    font-weight: var(--font-weight-semibold);
  }

  .menu-row {
    min-height: 2.5rem;
    font-size: var(--font-size-md);
  }

  .menu-row[data-highlighted] {
    background: var(--faint);
  }

  .new {
    text-decoration: none;
  }

  :global(.workspace-divider) {
    flex: none;
    margin: var(--space-1) 0;
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .sheet-row {
    min-height: var(--touch-target);
    border: 0;
    background: none;
    font: inherit;
    font-size: var(--font-size-lg);
    text-align: left;
  }

  .failure {
    padding: var(--space-1) var(--space-3);
    font-size: var(--font-size-xs);
    color: var(--bad);
  }

  :global(.workspace-scrim) {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .workspace-sheet {
    position: fixed;
    inset: auto 0 0;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    max-height: 90dvh;
    padding: var(--space-2) var(--space-4)
      calc(var(--space-4) + env(safe-area-inset-bottom));
    overflow-y: auto;
    background: var(--surface);
    color: var(--ink);
    border: var(--border-hairline) solid var(--line);
    border-bottom: 0;
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    box-shadow: var(--shadow-float);
  }

  .workspace-sheet:focus-visible {
    outline: none;
  }

  .grab {
    align-self: center;
    width: 2.5rem;
    height: 0.25rem;
    margin-bottom: var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--line);
  }

  .heading {
    padding: var(--space-2) var(--space-3);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
    color: var(--ink-muted);
  }
</style>
