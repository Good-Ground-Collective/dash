<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import IdentityRow from '#lib/agent-profiles-ui/IdentityRow.svelte';
  import type { JiraAgentAccessState } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
  import { JiraAgentStandings } from '#lib/connections/agent-access/jira-agent-standings.ts';
  import JiraLoginDetails from '#lib/connections-ui/agent-access/JiraLoginDetails.svelte';

  /** The Jira identity agents have on each site. None of it is shown by a Mission Control that has no such list. */
  let {
    jira,
    manageable,
  }: {
    jira: JiraAgentAccessState;
    manageable: boolean;
  } = $props();
</script>

{#snippet settings(site: string | null)}
  {#if manageable}
    <a class="auth-button quiet small" href="/settings/integrations/jira">
      Jira settings{#if site !== null}<span class="visually-hidden">
          for {site}
        </span>{/if}
    </a>
  {/if}
{/snippet}

{#if jira.kind === 'listed'}
  {#each jira.list.sites as site (site.site)}
    {@const standing = JiraAgentStandings.inUse(site)}
    <IdentityRow
      name="Jira"
      label="Jira, {site.site}"
      icon="jira"
      tone={standing.pill.tone}
      status={standing.pill.label}
    >
      {#snippet details()}
        <span>{site.site}</span>
        <span class="muted">{JiraAgentStandings.summary(site)}</span>
        <JiraLoginDetails {standing} />
      {/snippet}
      {#snippet actions()}
        {@render settings(site.site)}
      {/snippet}
    </IdentityRow>
  {:else}
    <IdentityRow name="Jira" icon="jira" status="Not connected">
      {#snippet actions()}
        {@render settings(null)}
      {/snippet}
    </IdentityRow>
  {/each}
{:else if jira.kind !== 'absent'}
  <IdentityRow name="Jira" icon="jira">
    {#snippet details()}
      <span class="muted">Mission Control didn’t send it.</span>
    {/snippet}
    {#snippet actions()}
      {@render settings(null)}
    {/snippet}
  </IdentityRow>
{/if}

<style>
  a {
    text-decoration: none;
  }

  .muted {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
