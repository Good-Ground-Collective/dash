<script lang="ts">
  import { Tooltip } from 'bits-ui';
  import type { Snippet } from 'svelte';

  let {
    name,
    shown,
    children,
  }: {
    name: string;
    /** Whether the part shows only its icon, so its name has to be offered beside it. */
    shown: boolean;
    /** The part itself, which spreads the props it is given. */
    children: Snippet<[Record<string, unknown>]>;
  } = $props();

  let open = $state(false);
</script>

<Tooltip.Root
  disabled={!shown}
  bind:open={() => shown && open, (next) => (open = next)}
>
  <Tooltip.Trigger>
    {#snippet child({ props: { type: _type, disabled: _disabled, ...props } })}
      {@render children(props)}
    {/snippet}
  </Tooltip.Trigger>
  <Tooltip.Portal>
    <Tooltip.Content side="right" sideOffset={10} collisionPadding={8}>
      {#snippet child({ wrapperProps, props, open })}
        {#if open}
          <div {...wrapperProps} style:z-index="var(--z-popover)">
            <div {...props} class="sidebar-tooltip">{name}</div>
          </div>
        {/if}
      {/snippet}
    </Tooltip.Content>
  </Tooltip.Portal>
</Tooltip.Root>

<style>
  .sidebar-tooltip {
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    white-space: nowrap;
  }
</style>
