<script lang="ts">
  import { Tooltip } from 'bits-ui';
  import { type Snippet, untrack } from 'svelte';
  import type { Viewer } from '#lib/api/mission-control.ts';
  import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
  import type { BuildStamp } from '#lib/build/build-stamp.ts';
  import AwayPill from '#lib/presence-ui/AwayPill.svelte';
  import NeedsYou from '#lib/shell/NeedsYou.svelte';
  import PrimaryNav from '#lib/shell/PrimaryNav.svelte';
  import type { SidebarChoice } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';
  import { sidebarChoiceStore } from '#lib/shell/sidebar/sidebar-choice-store.ts';
  import SidebarName from '#lib/shell/sidebar/SidebarName.svelte';
  import SidebarToggle from '#lib/shell/sidebar/SidebarToggle.svelte';
  import { wideEnoughForSidebar } from '#lib/shell/wide-enough-for-sidebar.ts';
  import ViewerAvatar from '#lib/shell/ViewerAvatar.svelte';
  import WorkspaceMenu from '#lib/shell/WorkspaceMenu.svelte';

  let {
    viewer,
    workspaces,
    build,
    sidebar: rendered,
    children,
  }: {
    viewer: Viewer | null;
    workspaces: MyWorkspaces | null;
    build: BuildStamp;
    sidebar: SidebarChoice;
    children: Snippet;
  } = $props();

  /** Taken once: a later load can't undo a choice a blocked cookie jar never stored. */
  let choice = $state(untrack(() => rendered));
  const expanded = $derived(choice === 'expanded');
  const iconOnly = $derived(wideEnoughForSidebar.current && !expanded);

  function toggleSidebar(): void {
    choice = expanded ? 'collapsed' : 'expanded';
    sidebarChoiceStore.write(choice);
  }

  let topbarHeight = $state(0);
  let sidebar: HTMLDivElement;
  let content: HTMLElement;
  let needsYou: HTMLDivElement;

  /**
   * Keeps keyboard order matching the screen: Needs you follows the account in the sidebar, and follows the page when it floats over its bottom corner.
   * The one element is moved, so an open panel and what has been announced stay as they are.
   */
  function keepNeedsYouInKeyboardOrder(): void {
    const inPlace = wideEnoughForSidebar.current
      ? needsYou.parentElement === sidebar
      : needsYou.previousElementSibling === content;
    if (inPlace) return;

    const focused = document.activeElement;
    const heldFocus =
      focused instanceof HTMLElement && needsYou.contains(focused);
    if (wideEnoughForSidebar.current) sidebar.append(needsYou);
    else content.after(needsYou);
    if (heldFocus) focused.focus({ preventScroll: true });
  }

  $effect(keepNeedsYouInKeyboardOrder);
</script>

<Tooltip.Provider delayDuration={100} ignoreNonKeyboardFocus>
  <div
    class="shell"
    data-sidebar={choice}
    style:--shell-topbar-height="{topbarHeight}px"
  >
    <div class="sidebar" bind:this={sidebar}>
      <header class="topbar" bind:clientHeight={topbarHeight}>
        <div class="topbar-inner">
          {#if viewer && workspaces}
            <WorkspaceMenu {workspaces} {iconOnly} />
          {:else}
            <SidebarName name="Dash" tooltip={iconOnly}>
              {#snippet children(props)}
                <a {...props} class="brand" href="/">
                  <img class="app-icon" src="/favicon.svg" alt="" />
                  <span class="sidebar-name">Dash</span>
                </a>
              {/snippet}
            </SidebarName>
          {/if}
          <PrimaryNav {iconOnly} />
          <SidebarToggle {expanded} {iconOnly} ontoggle={toggleSidebar} />
          <div class="actions">
            {#if viewer}
              <AwayPill compact={!expanded} />
            {/if}
            <ViewerAvatar {viewer} {build} />
          </div>
        </div>
      </header>

      <div class="needs-you-slot" bind:this={needsYou}>
        <NeedsYou {iconOnly} />
      </div>
    </div>

    <main class="content" bind:this={content}>
      {@render children()}
    </main>
  </div>
</Tooltip.Provider>

<style>
  /** `--shell-sticky-top` is what the sticky top bar covers, for a scroll margin to clear. */
  .shell {
    --shell-sticky-top: var(--shell-topbar-height, 0px);

    min-height: 100dvh;
    padding-inline: env(safe-area-inset-left) env(safe-area-inset-right);
    display: flex;
    flex-direction: column;
  }

  .sidebar,
  .needs-you-slot {
    display: contents;
  }

  .topbar {
    position: sticky;
    top: 0;
    z-index: 10;
    background: var(--surface);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  .topbar-inner {
    max-width: var(--content-width);
    margin: 0 auto;
    padding: var(--space-2) var(--space-5);
    display: flex;
    align-items: center;
    gap: var(--space-5);
  }

  .brand {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.01em;
    color: var(--ink);
    text-decoration: none;
  }

  .app-icon {
    display: none;
  }

  .actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .content {
    flex: 1;
    width: 100%;
    max-width: var(--content-width);
    margin: 0 auto;
    padding: var(--space-6) var(--space-5)
      calc(var(--space-float-clearance) + env(safe-area-inset-bottom));
  }

  .shell:has(:global([data-layout='full'])) {
    height: 100dvh;
  }

  .content:has(:global([data-layout='full'])) {
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-width: none;
    padding: 0;
    overflow: hidden;
  }

  .shell:has(:global([data-layout='full'])) :global(.needs-you) {
    display: none;
  }

  @media (width >= 73rem) {
    .shell {
      --sidebar-width: 4.25rem;
      --shell-sticky-top: 0px;

      display: grid;
      grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    }

    .shell[data-sidebar='expanded'] {
      --sidebar-width: 14rem;
    }

    /** Names a collapsed sidebar doesn't show, still read by screen readers. */
    .shell[data-sidebar='collapsed'] :global(.sidebar-name) {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .sidebar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      min-width: 0;
      height: 100dvh;
      overflow: hidden;
      padding: var(--space-3) calc(var(--space-3) - var(--border-divider))
        calc(var(--space-3) + env(safe-area-inset-bottom)) var(--space-3);
      background: var(--surface);
      border-right: var(--border-divider) solid var(--line-divider);
    }

    .topbar {
      position: static;
      display: flex;
      flex: 1;
      flex-direction: column;
      min-height: 0;
      border-bottom: 0;
    }

    .topbar-inner {
      flex: 1;
      flex-direction: column;
      align-items: stretch;
      gap: var(--space-1);
      width: 100%;
      min-height: 0;
      max-width: none;
      padding: 0;
    }

    .brand {
      position: relative;
      flex: none;
      gap: var(--space-3);
      margin-bottom: var(--space-2);
      overflow: hidden;
      padding-inline: calc((var(--touch-target) - 2rem) / 2);
      white-space: nowrap;
    }

    .app-icon {
      display: block;
      flex: none;
      width: 2rem;
      height: 2rem;
    }

    .topbar-inner :global(.primary-nav) {
      flex: 1;
      min-height: 0;
      margin-inline: calc(var(--space-1) * -1);
      padding: var(--space-1);
    }

    .actions {
      position: relative;
      flex: none;
      flex-direction: row-reverse;
      justify-content: flex-end;
      margin: 0 0 var(--space-1);
    }

    .content {
      padding-bottom: calc(var(--space-6) + env(safe-area-inset-bottom));
    }

    .shell:has(:global([data-layout='full'])) {
      --sidebar-width: 0rem;

      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
    }

    .shell:has(:global([data-layout='full'])) .sidebar {
      display: none;
    }
  }

  @media (width >= 73rem) and (prefers-reduced-motion: no-preference) {
    .shell {
      transition: grid-template-columns 180ms ease;
    }
  }

  @media (width < 40rem) {
    .topbar-inner {
      flex-wrap: wrap;
      gap: var(--space-2) var(--space-4);
      padding: var(--space-2) var(--space-4);
    }

    .topbar-inner :global(.primary-nav) {
      order: 3;
      flex-basis: 100%;
    }

    .content {
      padding: var(--space-5) var(--space-4)
        calc(var(--space-float-clearance) + env(safe-area-inset-bottom));
    }
  }
</style>
