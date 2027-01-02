<script lang="ts">
  import AgentClaudeTokensSection from '#lib/agent-profiles-ui/AgentClaudeTokensSection.svelte';
  import AgentDetails from '#lib/agent-profiles-ui/AgentDetails.svelte';
  import AgentPanel from '#lib/agent-profiles-ui/AgentPanel.svelte';
  import ArchiveAgent from '#lib/agent-profiles-ui/ArchiveAgent.svelte';
  import BenchAssignments from '#lib/agent-profiles-ui/BenchAssignments.svelte';
  import IdentitySection from '#lib/agent-profiles-ui/IdentitySection.svelte';
  import PluginToggles from '#lib/agent-profiles-ui/PluginToggles.svelte';
  import type { AgentProfileSection } from '#lib/server/agents/agent-profiles-action.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let timeZone = $derived(data.viewer?.timeZone ?? 'UTC');

  const refusal = (section: AgentProfileSection): string | null =>
    form?.agent?.section === section ? form.agent.message : null;
</script>

<a class="back" href="/settings/agents">All agents</a>

{#if data.agent.status === 'failed'}
  <SettingsPageTitle title="Agent" />

  <AgentPanel label="Agent">
    <p class="muted">Mission Control didn’t send this agent.</p>
  </AgentPanel>
{:else}
  {@const { profile, plugins, tokens, benches } = data.agent}
  <SettingsPageTitle title={profile.name} />

  {#key profile.id}
    <AgentDetails
      {profile}
      message={refusal('details') ?? refusal('persona')}
      saved={form?.agent?.section === 'details' && form.agent.message === null}
    />
    <PluginToggles {plugins} message={refusal('plugins')} />
    <IdentitySection
      app={profile.githubApp}
      jira={data.agent.jira}
      result={form?.identity ?? null}
    />
    <AgentClaudeTokensSection {tokens} {timeZone} message={refusal('tokens')} />
    <BenchAssignments {benches} message={refusal('benches')} />
    <ArchiveAgent {profile} message={refusal('archive')} />
  {/key}
{/if}

<style>
  .back {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: var(--touch-target);
    color: var(--ink-muted);
  }

  .muted {
    color: var(--ink-muted);
  }
</style>
