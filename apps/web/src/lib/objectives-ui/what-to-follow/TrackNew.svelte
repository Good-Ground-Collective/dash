<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { GithubFollowConnectionsState } from '#lib/objectives/github-follow-connections.ts';
  import WhatToFollow from '#lib/objectives-ui/what-to-follow/WhatToFollow.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    githubConnections,
  }: { githubConnections: GithubFollowConnectionsState } = $props();

  const management = getConnectionManagement();
</script>

<Dialog.Root>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <button {...props} class="track" type="button">
        {management.allowed ? 'Track new' : 'Followed'}
      </button>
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
        <div {...props} class="sheet">
          <header>
            <Dialog.Title>
              {#snippet child({ props: titleProps })}
                <h2 {...titleProps}>
                  {management.allowed ? 'What to follow' : 'Followed'}
                </h2>
              {/snippet}
            </Dialog.Title>
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button {...closeProps} class="close" type="button">
                  Close
                </button>
              {/snippet}
            </Dialog.Close>
          </header>
          {#if management.allowed}
            <Dialog.Description>
              {#snippet child({ props: descriptionProps })}
                <p {...descriptionProps} class="muted">
                  Pick the work Dash tracks as objectives. Connections to each
                  tracker live in Settings.
                </p>
              {/snippet}
            </Dialog.Description>
          {/if}
          <WhatToFollow {githubConnections} />
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .track,
  .close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .track:hover,
  .close:hover {
    border-color: var(--ink-muted);
  }

  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .sheet {
    position: fixed;
    inset-block: 0;
    inset-inline-end: 0;
    z-index: var(--z-popover);
    display: grid;
    align-content: start;
    gap: var(--space-4);
    box-sizing: border-box;
    width: min(34rem, 100vw);
    max-width: 100vw;
    padding: var(--density-panel);
    overflow: hidden auto;
    background: var(--surface);
    border-inline-start: var(--border-hairline) solid var(--line);
    box-shadow: var(--shadow-float);
  }

  @media (width <= 40rem) {
    .sheet {
      width: 100vw;
      border-inline-start: none;
    }
  }

  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
