<script lang="ts">
  import { DropdownMenu } from 'bits-ui';
  import type { StudioVersionOption } from '#lib/artifacts/studio/studio-view-model.ts';

  /** The version button, “v3 of 3”, and the menu of versions behind it. Choosing a version loads it in every frame; choosing the newest goes back to following it. */
  let {
    label,
    versions,
    shown,
    latest,
    onchoose,
  }: {
    label: string;
    versions: StudioVersionOption[];
    shown: number;
    latest: number;
    /** Called with the version chosen, `null` for the newest. */
    onchoose: (version: number | null) => void;
  } = $props();
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>
    {#snippet child({ props })}
      <button
        {...props}
        type="button"
        class="trigger"
        data-part="studio-versions"
      >
        <span class="version">{label}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    {/snippet}
  </DropdownMenu.Trigger>
  <DropdownMenu.Portal>
    <DropdownMenu.Content align="end" sideOffset={8} collisionPadding={8}>
      {#snippet child({ wrapperProps, props })}
        <div {...wrapperProps} style:z-index="var(--z-popover)">
          <div {...props} class="menu">
            {#each versions as option (option.version)}
              <DropdownMenu.Item
                onSelect={() =>
                  onchoose(option.version === latest ? null : option.version)}
              >
                {#snippet child({ props: itemProps })}
                  <div
                    {...itemProps}
                    class="item"
                    aria-current={option.version === shown ? 'true' : undefined}
                  >
                    {option.label}
                  </div>
                {/snippet}
              </DropdownMenu.Item>
            {/each}
          </div>
        </div>
      {/snippet}
    </DropdownMenu.Content>
  </DropdownMenu.Portal>
</DropdownMenu.Root>

<style>
  .trigger {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .trigger:hover {
    background: var(--faint);
  }

  .version {
    font-family: var(--font-mono);
  }

  .trigger svg {
    width: 0.75rem;
    height: 0.75rem;
    fill: none;
    stroke: var(--ink-muted);
    stroke-width: 2;
  }

  .menu {
    display: flex;
    flex-direction: column;
    min-width: 8rem;
    padding: var(--space-1);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .item {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  .item[data-highlighted] {
    background: var(--faint);
  }

  .item[aria-current='true'] {
    font-weight: var(--font-weight-semibold);
    box-shadow: inset 0 0 0 1px var(--ink);
  }
</style>
