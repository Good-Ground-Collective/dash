<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import CloseIcon from '#lib/objectives-ui/mission-start/CloseIcon.svelte';
  import { Dialog } from 'bits-ui';
  import MissionStartForm from '#lib/objectives-ui/mission-start/MissionStartForm.svelte';
  import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';
  import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';

  let {
    offer,
    timeZone,
    workspaceId,
    message,
  }: {
    offer: MissionStartOffer;
    timeZone: string | undefined;
    workspaceId: string | null;
    /** Why Mission Control didn't start the mission or the preparation chat, or `null`. */
    message: string | null;
  } = $props();

  let open = $state(false);
  let ready = $state(false);

  $effect(() => {
    ready = true;
  });
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger class="auth-button" disabled={!ready}>
    {MissionStartWording.TRIGGER}
  </Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content>
      {#snippet child({ props })}
        <div {...props} class="sheet" data-part="mission-start-sheet">
          <header>
            <div class="heading">
              <span class="eyebrow">{MissionStartWording.eyebrow(offer)}</span>
              <Dialog.Title>
                {#snippet child({ props: titleProps })}
                  <h2 {...titleProps}>
                    {MissionStartWording.heading(offer.title)}
                  </h2>
                {/snippet}
              </Dialog.Title>
            </div>
            <Dialog.Close>
              {#snippet child({ props: closeProps })}
                <button {...closeProps} type="button" class="close">
                  <span class="visually-hidden">Close</span>
                  <CloseIcon size={14} />
                </button>
              {/snippet}
            </Dialog.Close>
          </header>
          <MissionStartForm
            {offer}
            {timeZone}
            {workspaceId}
            {message}
            onCancel={() => (open = false)}
          />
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
    inset: 0 0 0 auto;
    z-index: var(--z-popover);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    width: min(35rem, 100%);
    background: var(--surface);
    border-left: var(--border-hairline) solid var(--line);
    box-shadow: var(--shadow-float);
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .heading {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .eyebrow {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  h2 {
    overflow-wrap: anywhere;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
  }

  .close {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    color: var(--ink);
    cursor: pointer;
  }

  .close:hover {
    background: var(--faint);
  }

  @media (width < 40rem) {
    .sheet {
      width: 100%;
      height: 100dvh;
      border-left: 0;
    }

    header {
      padding-inline: var(--space-4);
    }
  }
</style>
