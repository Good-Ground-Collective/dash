<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';
  import type { JiraSite } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import { JiraAgentAccessFlow } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
  import { JiraAgentAccessListingSvelte } from '#lib/connections/agent-access/jira-agent-access-listing.svelte.ts';
  import JiraAgentSiteAccess from '#lib/connections-ui/agent-access/JiraAgentSiteAccess.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  /** What the workspace's agents use on each Jira site. */
  let {
    sites,
    unlisted,
  }: {
    /** The sites connected, as the panel beside this one lists them; null until they are read. */
    sites: JiraSite[] | null;
    /** Whether listing them failed. */
    unlisted: boolean;
  } = $props();

  const flow = new JiraAgentAccessFlow({
    access: HttpJiraAgentAccess.inBrowser({ baseUrl: API_BASE_URL }),
  });
  const management = getConnectionManagement();
  const listing = new JiraAgentAccessListingSvelte({ flow });

  let title = $state<HTMLHeadingElement>();

  const connectedSitesKey = $derived(
    sites === null && !unlisted
      ? null
      : (sites ?? [])
          .map(({ site }) => site)
          .sort()
          .join(' '),
  );

  const shown = $derived(listing.shown);

  /** With the section gone, the Sites panel's heading, which is still there, takes the focus. */
  const focusRemainingHeading = async (): Promise<void> => {
    await tick();
    const remaining = title?.isConnected
      ? title
      : document.getElementById('jira-sites-title');
    remaining?.focus();
  };

  const readWhenTabVisible = (): void => {
    if (document.visibilityState === 'visible' && connectedSitesKey !== null) {
      void listing.read();
    }
  };

  $effect(() => {
    if (connectedSitesKey !== null) untrack(() => void listing.read());
  });
</script>

<svelte:document onvisibilitychange={readWhenTabVisible} />

{#if shown?.kind === 'problem' || (shown?.kind === 'listed' && shown.list.sites.length > 0)}
  <section class="panel" aria-labelledby="jira-agent-access-title">
    <h2 id="jira-agent-access-title" tabindex="-1" bind:this={title}>
      Agent access
    </h2>

    {#if shown.kind === 'problem'}
      <p class="muted" role="status">{shown.message}</p>
    {:else}
      {@const { installUrl } = shown.list}
      <ul class="sites">
        {#each shown.list.sites as site (site.site)}
          <li>
            <JiraAgentSiteAccess
              {site}
              {installUrl}
              {flow}
              manageable={management.allowed}
              onlisted={(list) => void listing.showChanged(list)}
              onrefused={() => void listing.read()}
              ongone={() => void focusRemainingHeading()}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  .sites {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sites > li + li {
    padding-top: var(--space-4);
    border-top: var(--border-divider) solid var(--line-divider);
  }
</style>
