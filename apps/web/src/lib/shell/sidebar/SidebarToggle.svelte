<script lang="ts">
  import { mergeProps } from 'bits-ui';
  import ShellIcon from '#lib/shell/ShellIcon.svelte';
  import SidebarName from '#lib/shell/sidebar/SidebarName.svelte';

  let {
    expanded,
    iconOnly,
    ontoggle,
  }: { expanded: boolean; iconOnly: boolean; ontoggle: () => void } = $props();

  const label = $derived(expanded ? 'Collapse sidebar' : 'Expand sidebar');
</script>

<SidebarName name={label} tooltip={iconOnly}>
  {#snippet children(props)}
    <button
      {...mergeProps(props, { onclick: ontoggle })}
      class="sidebar-toggle"
      type="button"
      aria-expanded={expanded}
      aria-label={label}
    >
      <ShellIcon name="sidebar" />
      <span class="sidebar-name">{expanded ? 'Collapse' : 'Expand'}</span>
    </button>
  {/snippet}
</SidebarName>

<style>
  .sidebar-toggle {
    display: none;
  }

  @media (width >= 73rem) {
    .sidebar-toggle {
      position: relative;
      display: flex;
      flex: none;
      align-items: center;
      gap: var(--space-3);
      min-height: var(--touch-target);
      overflow: hidden;
      padding: 0 var(--space-3);
      border: 0;
      border-radius: var(--radius-control);
      background: none;
      font-size: var(--font-size-md);
      font-weight: var(--font-weight-medium);
      color: var(--ink-muted);
      white-space: nowrap;
      cursor: pointer;
    }

    .sidebar-toggle:hover {
      color: var(--ink);
      background: var(--faint);
    }
  }
</style>
