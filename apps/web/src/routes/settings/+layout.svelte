<script lang="ts">
  import SettingsSectionPicker from '#lib/settings-ui/SettingsSectionPicker.svelte';
  import SettingsSidebar from '#lib/settings-ui/SettingsSidebar.svelte';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();
</script>

<div class="settings">
  <div class="sidebar">
    <SettingsSidebar workspaces={data.workspaces} />
  </div>

  <div class="picker">
    <SettingsSectionPicker workspaces={data.workspaces} />
  </div>

  <div class="section">
    {@render children()}
  </div>
</div>

<style>
  .settings {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-5);
  }

  .sidebar {
    flex: 0 0 200px;
  }

  .section {
    display: grid;
    flex: 1 1 28rem;
    gap: var(--space-5);
    min-width: 0;
    max-width: 52rem;
  }

  .picker {
    display: none;
  }

  @media (width < 45rem) {
    .sidebar {
      display: none;
    }

    .picker {
      display: block;
      flex-basis: 100%;
    }
  }
</style>
