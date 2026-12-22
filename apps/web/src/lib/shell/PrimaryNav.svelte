<script lang="ts">
  import { page } from '$app/state';
  import { NavItems, navItems } from '#lib/shell/nav-items.ts';
  import ShellIcon from '#lib/shell/ShellIcon.svelte';
  import SidebarName from '#lib/shell/sidebar/SidebarName.svelte';

  let { iconOnly }: { iconOnly: boolean } = $props();

  const listed = $derived(NavItems.listed({ items: navItems, iconOnly }));
</script>

<nav class="primary-nav" aria-label="Primary">
  <ul>
    {#each listed as item (item.href)}
      <li>
        {#if item.available}
          <SidebarName name={item.label} tooltip={iconOnly}>
            {#snippet children(props)}
              <a
                {...props}
                class="nav-link"
                href={item.href}
                aria-current={NavItems.isCurrent({
                  pathname: page.url.pathname,
                  href: item.href,
                })
                  ? 'page'
                  : undefined}
              >
                <ShellIcon name={item.icon} />
                <span class="sidebar-name">{item.label}</span>
              </a>
            {/snippet}
          </SidebarName>
        {:else}
          <span class="nav-link unavailable">
            <ShellIcon name={item.icon} />
            <span class="sidebar-name">
              {item.label}<span class="visually-hidden">
                {' (not built yet)'}
              </span>
            </span>
          </span>
        {/if}
      </li>
    {/each}
  </ul>
</nav>

<style>
  .primary-nav {
    overflow-x: auto;
    scrollbar-width: none;
  }

  ul {
    display: flex;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .nav-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
    color: var(--ink-muted);
    text-decoration: none;
    white-space: nowrap;
  }

  a.nav-link:hover {
    color: var(--ink);
    background: var(--faint);
  }

  a.nav-link[aria-current='page'] {
    color: var(--ink);
    background: var(--faint);
  }

  .unavailable {
    cursor: default;
  }

  @media (width >= 73rem) {
    .primary-nav {
      overflow: hidden auto;
      scrollbar-width: thin;
    }

    ul {
      flex-direction: column;
    }

    .nav-link {
      position: relative;
      display: flex;
      gap: var(--space-3);
      overflow: hidden;
    }

    :global(.shell[data-sidebar='collapsed']) .primary-nav {
      scrollbar-width: none;
    }
  }

  @media (width < 40rem) {
    .primary-nav {
      mask-image: linear-gradient(
        to right,
        var(--ink) calc(100% - var(--space-4)),
        transparent
      );
    }

    ul {
      gap: 0;
      width: max-content;
      min-width: 100%;
      padding-inline-end: var(--space-4);
    }

    .nav-link {
      padding: 0 var(--space-2);
      font-size: var(--font-size-sm);
    }
  }
</style>
