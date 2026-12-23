<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import PluginToggleRow from '#lib/agent-profiles-ui/PluginToggleRow.svelte';
  import type { PluginChoice } from '#lib/agent-profiles/agent-profile-view.ts';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';

  let {
    plugins,
    message,
  }: {
    plugins: PluginChoice[];
    message: string | null;
  } = $props();

  const saving = new PendingSaveSvelte();
</script>

<AgentPanel label="Plugins" title="Plugins">
  {#if plugins.length === 0}
    <p class="muted">No plugins</p>
  {:else}
    <ul>
      {#each plugins as plugin (plugin.id)}
        <PluginToggleRow {plugin} busy={saving.busy} submit={saving.submit} />
      {/each}
    </ul>
  {/if}
  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
  {/if}
</AgentPanel>

<style>
  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul :global(li + li) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
