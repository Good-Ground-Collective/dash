<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import type { StudioDialog } from '#lib/artifacts/studio/dialog/studio-dialog.ts';
  import StudioDialogBody from '#lib/artifacts-ui/studio/StudioDialogBody.svelte';

  /**
   * Studio in a modal over the page, while one is asked for. Escape ends a comment or the picking
   * first and then closes it, answering nothing. A screen narrowed to a phone's width moves the
   * artifact into the sheet.
   */
  let { dialog }: { dialog: StudioDialog } = $props();

  const sheet = getArtifactSheet();
  const phone = new MediaQuery('width < 40rem', false);
  let body = $state<ReturnType<typeof StudioDialogBody>>();

  let request = $derived(dialog.request);

  $effect(() => {
    if (phone.current && request !== null) dialog.handOver(sheet);
  });

  function close(): void {
    void dialog.close();
  }
</script>

{#if request !== null}
  <Dialog.Root
    open={true}
    onOpenChange={(open) => {
      if (!open) close();
    }}
  >
    <Dialog.Portal>
      <Dialog.Overlay>
        {#snippet child({ props })}<div
            {...props}
            class="scrim"
          ></div>{/snippet}
      </Dialog.Overlay>
      <Dialog.Content
        onEscapeKeydown={(event) => {
          if (body?.escape()) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {#snippet child({ props })}
          <div {...props} class="modal" data-part="studio-dialog">
            {#key request.questionId}
              <StudioDialogBody bind:this={body} {request} onclose={close} />
            {/key}
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-scrim);
    background: var(--scrim);
  }

  .modal {
    position: fixed;
    inset: var(--space-5);
    z-index: var(--z-modal);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }
</style>
