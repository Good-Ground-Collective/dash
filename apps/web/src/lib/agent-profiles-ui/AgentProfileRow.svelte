<script lang="ts">
  import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import { AgentProfileView } from '#lib/agent-profiles/agent-profile-view.ts';

  let { profile }: { profile: AgentProfile } = $props();

  const bench = $derived(AgentProfileView.defaultBenchName(profile));
</script>

<li>
  <a href="/settings/agents/{profile.id}">
    <span class="name">{profile.name}</span>
    <span class="facts">
      <span>{AgentProfileView.pluginCount(profile)}</span>
      <span>{bench ?? 'No default bench'}</span>
    </span>
  </a>
</li>

<style>
  a {
    display: grid;
    gap: var(--space-1);
    min-height: var(--touch-target);
    padding: var(--space-3) 0;
    color: var(--ink);
    text-decoration: none;
  }

  a:hover .name {
    text-decoration: underline;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }
</style>
