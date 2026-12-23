<script lang="ts">
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import AgentProfileRow from '#lib/agent-profiles-ui/AgentProfileRow.svelte';
  import NewAgentForm from '#lib/agent-profiles-ui/NewAgentForm.svelte';
  import { AgentProfileView } from '#lib/agent-profiles/agent-profile-view.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const profiles = $derived(
    data.agents.status === 'loaded'
      ? AgentProfileView.byArchived(data.agents.profiles)
      : null,
  );
</script>

<SettingsPageTitle title="Agents" />

<NewAgentForm message={form?.agent.message ?? null} />

{#if profiles === null}
  <AgentPanel label="Agents">
    <p class="muted">Mission Control didn’t send your agents.</p>
  </AgentPanel>
{:else}
  <AgentPanel label="Agents">
    {#if profiles.active.length === 0}
      <p class="muted">No agents</p>
    {:else}
      <ul>
        {#each profiles.active as profile (profile.id)}
          <AgentProfileRow {profile} />
        {/each}
      </ul>
    {/if}
  </AgentPanel>

  {#if profiles.archived.length > 0}
    <details>
      <summary>Archived</summary>
      <AgentPanel label="Archived agents">
        <ul>
          {#each profiles.archived as profile (profile.id)}
            <AgentProfileRow {profile} />
          {/each}
        </ul>
      </AgentPanel>
    </details>
  {/if}
{/if}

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

  summary {
    min-height: var(--touch-target);
    padding-block: var(--space-3);
    color: var(--ink-muted);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }
</style>
