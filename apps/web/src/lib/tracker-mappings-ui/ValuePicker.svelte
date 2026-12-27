<script lang="ts">
  import { Dialog, Popover } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import type { OfferedValue } from '#lib/tracker-mappings/mapping-view.ts';

  let {
    label,
    offered,
    disabled,
    onpick,
  }: {
    label: string;
    offered: OfferedValue[];
    disabled: boolean;
    onpick: (value: string) => void;
  } = $props();

  const phone = new MediaQuery('(width < 40rem)');
  let open = $state(false);

  const pick = (value: string) => {
    open = false;
    onpick(value);
  };
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <button
    {...props}
    data-part="value-add"
    type="button"
    aria-label={label}
    disabled={disabled || offered.length === 0}
  >
    <SolidIcon name="add" />
  </button>
{/snippet}

{#snippet options()}
  <ul data-part="value-options">
    {#each offered as option (option.value)}
      <li>
        <button
          type="button"
          data-part="value-option"
          onclick={() => {
            pick(option.value);
          }}
        >
          <span data-part="value-option-name">{option.value}</span>
          <span data-part="value-option-count">
            {option.ticketCount}
            {option.ticketCount === 1 ? 'ticket' : 'tickets'}
          </span>
        </button>
      </li>
    {/each}
  </ul>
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
          <div {...props} data-part="value-scrim"></div>
        {/snippet}
      </Dialog.Overlay>
      <Dialog.Content>
        {#snippet child({ props })}
          <div {...props} data-part="value-sheet">
            <Dialog.Title>
              {#snippet child({ props: titleProps })}
                <h2 {...titleProps} data-part="value-sheet-title">{label}</h2>
              {/snippet}
            </Dialog.Title>
            {@render options()}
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
      <Popover.Content align="start" sideOffset={6} collisionPadding={12}>
        {#snippet child({ wrapperProps, props, open: shown })}
          {#if shown}
            <div {...wrapperProps}>
              <div {...props} data-part="value-popover" aria-label={label}>
                {@render options()}
              </div>
            </div>
          {/if}
        {/snippet}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
{/if}

<style>
  [data-part='value-add'] {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: var(--border-hairline) dashed var(--ink-muted);
    border-radius: var(--radius-pill);
    background: none;
    color: var(--ink-muted);
    cursor: pointer;
  }

  [data-part='value-add']:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  [data-part='value-popover'] {
    width: min(20rem, calc(100vw - var(--space-6)));
    max-height: 60dvh;
    overflow-y: auto;
    padding: var(--space-2);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  [data-part='value-scrim'] {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  [data-part='value-sheet'] {
    position: fixed;
    inset: auto 0 0;
    z-index: var(--z-popover);
    display: grid;
    gap: var(--space-3);
    max-height: 80dvh;
    overflow-y: auto;
    padding: var(--space-4);
    background: var(--surface);
    border-top: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    box-shadow: var(--shadow-float);
  }

  [data-part='value-sheet-title'] {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  [data-part='value-options'] {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  [data-part='value-option'] {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    text-align: left;
    cursor: pointer;
  }

  [data-part='value-option']:hover {
    background: var(--faint);
  }

  [data-part='value-option-name'] {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  [data-part='value-option-count'] {
    flex: none;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }
</style>
