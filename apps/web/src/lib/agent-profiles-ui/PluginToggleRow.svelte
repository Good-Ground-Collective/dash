<script lang="ts">
  import type { SubmitFunction } from '$app/forms';
  import ToggleSwitch from '#lib/agent-profiles-ui/ToggleSwitch.svelte';
  import type { PluginChoice } from '#lib/agent-profiles/agent-profile-view.ts';

  let {
    plugin,
    busy,
    submit,
  }: {
    plugin: PluginChoice;
    busy: boolean;
    submit: SubmitFunction;
  } = $props();
</script>

<li>
  <span class="name">{plugin.id}</span>
  <ToggleSwitch
    action="?/plugin"
    label={plugin.id}
    on={plugin.selected}
    fields={{ plugin: plugin.id }}
    {busy}
    {submit}
  />
</li>

<style>
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-1) 0;
  }

  .name {
    min-width: 0;
    overflow-wrap: anywhere;
  }
</style>
