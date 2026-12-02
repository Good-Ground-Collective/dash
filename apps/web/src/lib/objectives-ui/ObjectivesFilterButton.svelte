<script lang="ts">
  import { Dialog, Popover } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import { tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { navigating } from '$app/state';
  import type { ObjectiveFilterTokens } from '#lib/objectives/facets/objective-filter-tokens.ts';

  let {
    tokens,
    visible,
  }: {
    tokens: ObjectiveFilterTokens;
    /** How many objectives the filters leave showing, for the sheet’s “Show N”. */
    visible: number;
  } = $props();

  const phone = new MediaQuery('(width < 40rem)');
  let open = $state(false);

  let row = $state<HTMLElement>();
  let busy = $derived(navigating.to !== null);

  const go = (href: string): Promise<void> =>
    goto(href, { replace: true, reset: false });

  let show = $state<HTMLElement>();

  const clearInSheet = async (): Promise<void> => {
    if (busy) return;
    await go(tokens.clearHref);
    await tick();
    show?.focus();
  };

  const goThenFocus = async (href: string, index: number): Promise<void> => {
    if (busy) return;
    await go(href);
    await tick();
    const next = row?.querySelectorAll<HTMLElement>('.token')[index];
    (next ?? row?.querySelector<HTMLElement>('[data-filter-trigger]'))?.focus();
  };
</script>

{#snippet trigger(props: Record<string, unknown>)}
  <button {...props} class="button" type="button" data-filter-trigger>
    Filter
    {#if tokens.count > 0}
      <span class="badge" aria-hidden="true">{tokens.count}</span>
      <span class="visually-hidden">, {tokens.count} active</span>
    {/if}
  </button>
{/snippet}

{#snippet groups()}
  {#each tokens.sections as section (section.name)}
    <fieldset class="group">
      <legend>{section.label}</legend>
      <div class="options">
        {#each section.options as option (option.value)}
          <label class="check">
            <input
              type="checkbox"
              checked={option.shown}
              aria-disabled={busy}
              onclick={(event) => {
                if (busy) event.preventDefault();
              }}
              onchange={() => go(option.href)}
            />
            {option.label}
          </label>
        {/each}
      </div>
    </fieldset>
  {/each}
{/snippet}

<div class="row" bind:this={row}>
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
                    <h2 {...titleProps}>Filter</h2>
                  {/snippet}
                </Dialog.Title>
                <Dialog.Description class="visually-hidden">
                  Choose what the objectives list shows.
                </Dialog.Description>
              </header>
              <div class="body">{@render groups()}</div>
              <footer>
                <button
                  class="quiet"
                  type="button"
                  disabled={tokens.count === 0}
                  onclick={clearInSheet}
                >
                  Clear
                </button>
                <Dialog.Close>
                  {#snippet child({ props: closeProps })}
                    <button
                      {...closeProps}
                      bind:this={show}
                      class="primary"
                      type="button"
                    >
                      Show {visible}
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
        <Popover.Content align="start" sideOffset={6} collisionPadding={12}>
          {#snippet child({ wrapperProps, props, open: shown })}
            {#if shown}
              <div {...wrapperProps}>
                <div {...props} class="panel" aria-label="Filter objectives">
                  {@render groups()}
                </div>
              </div>
            {/if}
          {/snippet}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  {/if}
  {#each tokens.tokens as token, index (token.key)}
    <button
      class="token"
      type="button"
      aria-label={token.removeLabel}
      onclick={() => goThenFocus(token.href, index)}
    >
      {token.text}
      <span aria-hidden="true">×</span>
    </button>
  {/each}
  {#if tokens.count > 0}
    <button
      class="clear"
      type="button"
      onclick={() => goThenFocus(tokens.clearHref, -1)}
    >
      Clear
    </button>
  {/if}
</div>

<style>
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  .button,
  .token,
  .quiet,
  .primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .button,
  .quiet,
  .primary {
    border-radius: var(--radius-control);
  }

  .button:hover,
  .token:hover,
  .quiet:hover:not(:disabled) {
    border-color: var(--ink-muted);
  }

  .badge {
    display: inline-grid;
    place-items: center;
    min-width: 1.25rem;
    height: 1.25rem;
    padding: 0 var(--space-1);
    border-radius: var(--radius-pill);
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-xs);
  }

  .token {
    min-width: 0;
    max-width: 100%;
    border-radius: var(--radius-pill);
    color: var(--ink-muted);
    font-weight: var(--font-weight-regular);
    overflow-wrap: anywhere;
  }

  .token:hover {
    color: var(--ink);
  }

  .clear {
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  .clear:hover {
    color: var(--ink);
  }

  .panel {
    display: grid;
    gap: var(--space-3);
    width: min(26rem, calc(100vw - var(--space-6)));
    max-height: 70dvh;
    overflow-y: auto;
    padding: var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .group {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    padding: 0;
    margin-bottom: var(--space-1);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .options {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
  }

  @media (width < 24rem) {
    .options {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .check {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    font-size: var(--font-size-sm);
    white-space: nowrap;
    cursor: pointer;
  }

  .check input {
    flex: none;
    width: 1.125rem;
    height: 1.125rem;
    margin: 0;
    accent-color: var(--ink);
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
    grid-template-rows: auto minmax(0, 1fr) auto;
    max-height: 90dvh;
    background: var(--surface);
    border-top: var(--border-divider) solid var(--line-divider);
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    box-shadow: var(--shadow-float);
  }

  header {
    padding: var(--space-4) var(--space-4) var(--space-2);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .body {
    display: grid;
    gap: var(--space-3);
    min-height: 0;
    overflow-y: auto;
    padding: 0 var(--space-4) var(--space-3);
  }

  footer {
    display: flex;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .quiet:disabled {
    color: var(--ink-muted);
    cursor: not-allowed;
  }

  .primary {
    flex: 1;
    border-color: var(--ink);
    background: var(--ink);
    color: var(--surface);
  }
</style>
