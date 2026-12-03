<script lang="ts">
  import { Dialog, Popover } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import {
    type SnoozeOption,
    SnoozeTimes,
  } from '#lib/review-queue/snooze-times.ts';

  let {
    open = $bindable(false),
    title,
    timeZone,
    onChoose,
  }: {
    open?: boolean;
    /** The pull request's title, so the button says which request it snoozes. */
    title: string;
    timeZone: string;
    onChoose: (option: SnoozeOption) => void;
  } = $props();

  const phone = new MediaQuery('(width < 40rem)');

  let options = $derived(
    open ? SnoozeTimes.options({ now: new Date(), timeZone }) : [],
  );

  function choose(option: SnoozeOption): void {
    open = false;
    onChoose(option);
  }
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <button {...props} class="trigger" type="button">
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5V8l2.25 1.5" />
    </svg>
    <span class="visually-hidden">Snooze {title}</span>
  </button>
{/snippet}

{#snippet choices()}
  {#each options as option (option.key)}
    <button class="choice" type="button" onclick={() => choose(option)}>
      <span class="label">{option.label}</span>
      <span class="when">
        {SnoozeTimes.clockLabel({ until: option.until, timeZone })}
        or until the next push
      </span>
    </button>
  {/each}
{/snippet}

{#if phone.current}
  <Dialog.Root bind:open>
    <Dialog.Trigger>
      {#snippet child({ props })}
        {@render trigger(props)}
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
                  <h2 {...titleProps}>Snooze</h2>
                {/snippet}
              </Dialog.Title>
              <Dialog.Description class="muted">
                {title}
              </Dialog.Description>
            </header>
            <div class="choices">{@render choices()}</div>
            <footer>
              <Dialog.Close>
                {#snippet child({ props: closeProps })}
                  <button {...closeProps} class="cancel" type="button">
                    Cancel
                  </button>
                {/snippet}
              </Dialog.Close>
            </footer>
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{:else}
  <Popover.Root bind:open>
    <Popover.Trigger>
      {#snippet child({ props })}
        {@render trigger(props)}
      {/snippet}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={6} collisionPadding={12}>
        {#snippet child({ wrapperProps, props, open: shown })}
          {#if shown}
            <div {...wrapperProps}>
              <div {...props} class="panel" aria-label="Snooze {title}">
                <div class="choices">{@render choices()}</div>
              </div>
            </div>
          {/if}
        {/snippet}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
{/if}

<style>
  .trigger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--ink-muted);
    cursor: pointer;
  }

  .trigger:hover {
    color: var(--ink);
    background: var(--faint);
  }

  .trigger:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  svg {
    width: 1.125rem;
    height: 1.125rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .panel {
    width: min(20rem, calc(100vw - var(--space-6)));
    padding: var(--space-2);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .choices {
    display: grid;
    gap: var(--space-1);
  }

  .choice {
    display: grid;
    gap: 2px;
    align-content: center;
    min-height: var(--touch-target);
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--ink);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .choice:hover,
  .choice:focus-visible {
    background: var(--faint);
  }

  .label {
    font-weight: var(--font-weight-medium);
  }

  .when {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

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
    display: grid;
    gap: var(--space-2);
    max-height: 90dvh;
    overflow-y: auto;
    padding: var(--space-4);
    background: var(--surface);
    border-top: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    box-shadow: var(--shadow-float);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  header :global(.muted) {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .cancel {
    width: 100%;
    min-height: var(--touch-target);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }
</style>
