<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { Dialog } from 'bits-ui';
  import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
  import {
    SettingsSections,
    settingsSection,
  } from '#lib/settings/settings-sections.ts';

  let { workspaces }: { workspaces: MyWorkspaces | null } = $props();

  const groups = $derived(SettingsSections.visible(workspaces));
  const uid = $props.id();
  let open = $state(false);

  afterNavigate(() => {
    open = false;
  });

  $effect(() => {
    const desktop = window.matchMedia('(width >= 45rem)');
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) open = false;
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  });
  const current = $derived(
    SettingsSections.current(page.url.pathname) ?? settingsSection,
  );
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <button {...props} class="trigger" type="button">
        <span class="trigger-kicker">Section</span>
        <span class="trigger-label">{current.label}</span>
        <span class="trigger-chevron" aria-hidden="true">▾</span>
      </button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Content>
      {#snippet child({ props })}
        <div {...props} class="sheet">
          <header class="sheet-header">
            <Dialog.Title>
              {#snippet child({ props: titleProps })}
                <h2 {...titleProps}>Settings sections</h2>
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
          <nav class="sections" aria-label="Settings sections">
            {#each groups as group, index (group.label)}
              <div class="group" role="group" aria-labelledby="{uid}-{index}">
                <span class="group-label" id="{uid}-{index}">
                  {group.label}
                </span>
                {#each group.sections as section (section.href)}
                  <a
                    class="item"
                    href={section.href}
                    aria-current={section.href === current.href
                      ? 'page'
                      : undefined}
                  >
                    {section.label}
                  </a>
                {/each}
              </div>
            {/each}
          </nav>
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .trigger {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    font: inherit;
    color: var(--ink);
    text-align: left;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .trigger-kicker {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .trigger-label {
    flex: 1;
    min-width: 0;
    font-weight: var(--font-weight-medium);
  }

  .trigger-chevron {
    color: var(--ink-muted);
  }

  .sheet {
    position: fixed;
    inset: 0;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    overflow-y: auto;
    background: var(--bg);
    color: var(--ink);
  }

  .sheet-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .close {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    font: inherit;
    color: var(--ink);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .sections {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group-label {
    padding: 0 var(--space-2) var(--space-1);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .item {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-control);
    color: var(--ink-muted);
    text-decoration: none;
  }

  .item[aria-current='page'] {
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    background: var(--surface);
    border-color: var(--line);
  }
</style>
