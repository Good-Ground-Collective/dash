<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Viewer } from '#lib/api/mission-control.ts';
  import type { BuildStamp } from '#lib/build/build-stamp.ts';
  import AwayPill from '#lib/presence-ui/AwayPill.svelte';
  import NeedsYou from '#lib/shell/NeedsYou.svelte';
  import PrimaryNav from '#lib/shell/PrimaryNav.svelte';
  import { wideEnoughForSidebar } from '#lib/shell/wide-enough-for-sidebar.ts';
  import ViewerAvatar from '#lib/shell/ViewerAvatar.svelte';

  let {
    viewer,
    build,
    children,
  }: { viewer: Viewer | null; build: BuildStamp; children: Snippet } = $props();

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

<div class="shell">
  <div class="sidebar" bind:this={sidebar}>
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="/">Dash</a>
        <PrimaryNav />
        <div class="actions">
          {#if viewer}
            <AwayPill />
          {/if}
          <ViewerAvatar {viewer} {build} />
        </div>
      </div>
    </header>

    <div class="needs-you-slot" bind:this={needsYou}>
      <NeedsYou />
    </div>
  </div>

  <main class="content" bind:this={content}>
    {@render children()}
  </main>
</div>

<style>
  .shell {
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
      --sidebar-width: 14rem;

      display: grid;
      grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    }

    .sidebar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      height: 100dvh;
      padding: var(--space-3) var(--space-3)
        calc(var(--space-3) + env(safe-area-inset-bottom));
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
      gap: var(--space-3);
      width: 100%;
      min-height: 0;
      max-width: none;
      padding: 0;
    }

    .brand {
      flex: none;
      padding-inline: var(--space-3);
    }

    .topbar-inner :global(.primary-nav) {
      flex: 1;
      min-height: 0;
      margin-inline: calc(var(--space-1) * -1);
      padding: var(--space-1);
    }

    .actions {
      flex-direction: row-reverse;
      justify-content: flex-end;
      margin: 0;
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
