<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  /** The comment form as a sheet rising from the bottom edge of a phone, under a scrim. Closing it, by Escape or a tap on the scrim, cancels the comment. */
  let {
    label,
    oncancel,
    children,
  }: {
    /** What the sheet is called to someone using a screen reader. */
    label: string;
    oncancel: () => void;
    children: Snippet;
  } = $props();
</script>

<Dialog.Root
  open={true}
  onOpenChange={(open) => {
    if (!open) oncancel();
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
        <div
          {...props}
          class="sheet"
          aria-label={label}
          data-part="comment-bottom-sheet"
        >
          {@render children()}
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

  .sheet {
    position: fixed;
    inset: auto 0 0;
    z-index: var(--z-popover);
    max-height: 90dvh;
    padding: var(--space-4) var(--space-4)
      calc(var(--space-4) + env(safe-area-inset-bottom));
    overflow-y: auto;
    border-top: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }
</style>
