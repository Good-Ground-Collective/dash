<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { enhance, type SubmitFunction } from '$app/forms';
  import { page } from '$app/state';
  import { OrphanActions } from '#lib/objectives/orphans/orphan-actions.ts';
  import type { OrphanTarget } from '#lib/objectives/orphans/orphan-targets.ts';

  let {
    nodeId,
    title,
    targets,
  }: { nodeId: string; title: string; targets: OrphanTarget[] } = $props();

  let open = $state(false);

  let failure = $derived.by(() => {
    const result = OrphanActions.result(page.form);
    return result !== null &&
      result.id === nodeId &&
      result.action === 'reparent'
      ? result.message
      : null;
  });

  const submitted: SubmitFunction =
    () =>
    async ({ result, update }) => {
      await update({ reset: false });
      if (result.type === 'success') open = false;
    };
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <button {...props} class="button">
        Move to…<span class="visually-hidden"> {title}</span>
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
        <div {...props} class="picker">
          <header>
            <Dialog.Title>
              {#snippet child({ props: titleProps })}
                <h2 {...titleProps}>Move to…</h2>
              {/snippet}
            </Dialog.Title>
            <Dialog.Description>
              {#snippet child({ props: descriptionProps })}
                <p {...descriptionProps}>
                  Pick the initiative or epic that takes over what you set for
                  {title}. Anything its tracker already sets stays as GitHub has
                  it.
                </p>
              {/snippet}
            </Dialog.Description>
          </header>
          {#if failure !== null}
            <p class="failure" role="alert">{failure}</p>
          {/if}
          {#if targets.length > 0}
            <ul class="targets" aria-label="Initiatives and epics">
              {#each targets as target (target.id)}
                <li>
                  <form method="POST" action="?/orphan" use:enhance={submitted}>
                    <input type="hidden" name="nodeId" value={nodeId} />
                    <input type="hidden" name="action" value="reparent" />
                    <input
                      type="hidden"
                      name="targetNodeId"
                      value={target.id}
                    />
                    <button
                      type="submit"
                      class="target"
                      data-kind={target.kind}
                    >
                      <span class="target-title">{target.title}</span>
                      <span class="target-where">
                        {target.within === null
                          ? 'Initiative'
                          : `Epic in ${target.within}`}
                      </span>
                    </button>
                  </form>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="empty">
              No initiatives or epics to move this to right now.
            </p>
          {/if}
          <footer>
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button {...closeProps} class="button">Cancel</button>
              {/snippet}
            </Dialog.Close>
          </footer>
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

  .picker {
    position: fixed;
    top: 12dvh;
    left: 50%;
    z-index: var(--z-popover);
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: var(--space-3);
    width: min(30rem, calc(100vw - var(--space-6)));
    max-height: 76dvh;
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

  header p,
  .empty {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .targets {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .target {
    display: grid;
    gap: var(--space-1);
    width: 100%;
    min-height: var(--touch-target);
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .target:hover {
    border-color: var(--ink-muted);
  }

  .target-title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .target-where {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .button {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .button:hover {
    border-color: var(--ink-muted);
  }

  footer {
    display: flex;
    justify-content: flex-end;
  }

  .failure {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }

  @media (width < 40rem) {
    .picker {
      inset: 0;
      transform: none;
      width: 100%;
      max-height: none;
      height: 100dvh;
      border: 0;
      border-radius: 0;
    }

    footer .button {
      width: 100%;
    }
  }
</style>
