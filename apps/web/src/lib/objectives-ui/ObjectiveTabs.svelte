<script lang="ts">
  import type { ObjectiveTabLink } from '#lib/objectives/tabs/objective-tabs.ts';
  import ObjectiveIcon from '#lib/objectives-ui/ObjectiveIcon.svelte';

  let { tabs }: { tabs: ObjectiveTabLink[] } = $props();

  const edgeRoom = 8;

  let strip = $state<HTMLUListElement>();
  let stripWidth = $state(0);
  let activeKey = $derived(tabs.find((tab) => tab.current)?.key);

  $effect(() => {
    if (strip === undefined || activeKey === undefined || stripWidth === 0) {
      return;
    }

    const active = strip.querySelector<HTMLElement>('[aria-current="page"]');
    if (active === null) return;

    const left = active.offsetLeft - edgeRoom;
    const right = active.offsetLeft + active.offsetWidth + edgeRoom;
    if (left < strip.scrollLeft) {
      strip.scrollLeft = Math.floor(left);
    } else if (right > strip.scrollLeft + stripWidth) {
      strip.scrollLeft = Math.ceil(right - stripWidth);
    }
  });
</script>

<nav class="tabs" aria-label="Objective">
  <ul bind:this={strip} bind:clientWidth={stripWidth}>
    {#each tabs as tab (tab.key)}
      <li>
        <a
          class="tab"
          href={tab.href}
          aria-current={tab.current ? 'page' : undefined}
          data-sveltekit-noscroll
        >
          <ObjectiveIcon name={tab.key} />
          {tab.label}
          {#if tab.count !== undefined}
            <span class="count">
              {tab.count}<span class="visually-hidden"> in total</span>
            </span>
          {/if}
        </a>
      </li>
    {/each}
  </ul>
</nav>

<style>
  .tabs {
    min-width: 0;
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  ul {
    position: relative;
    display: flex;
    gap: var(--space-1);
    overflow-x: auto;
    scrollbar-width: none;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-bottom: 2px solid transparent;
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    white-space: nowrap;
  }

  .tab:hover {
    color: var(--ink);
  }

  .tab[aria-current='page'] {
    border-bottom-color: var(--ink);
    color: var(--ink);
  }

  .count {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-xs);
  }

  @media (width < 40rem) {
    .tab {
      padding: 0 var(--space-2);
    }
  }
</style>
