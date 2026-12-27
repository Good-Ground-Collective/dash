<script lang="ts">
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { JiraSite } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import { HttpJiraSites } from '#lib/api/jira-sites/jira-sites.ts';
  import { JiraSiteFlow } from '#lib/connections/jira-site-flow.ts';
  import JiraFollowPicker from '#lib/objectives-ui/what-to-follow/JiraFollowPicker.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  const flow = new JiraSiteFlow({
    sites: HttpJiraSites.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const management = getConnectionManagement();

  let sites = $state<JiraSite[] | null>(null);
  let problem = $state<string | null>(null);

  onMount(() => {
    void flow.load().then((outcome) => {
      if (outcome.kind === 'sites') {
        sites = outcome.sites;
      } else if (outcome.kind === 'problem') {
        problem = outcome.message;
      } else {
        problem = 'Your session ended. Sign in again to choose what to follow.';
      }
    });
  });
</script>

<div class="jira" role="group" aria-labelledby="follow-jira-title">
  <h3 class="source" id="follow-jira-title">Jira</h3>

  {#if problem !== null}
    <p class="auth-error" role="alert">{problem}</p>
  {:else if sites === null}
    <p class="muted">Checking for Jira sites…</p>
  {:else if sites.length === 0}
    {#if management.allowed}
      <p class="muted">
        No Jira site is connected, so there is nothing to follow yet.
        <a class="quiet-link" href="/settings/integrations/jira">
          Connect one in Settings
        </a>.
      </p>
    {:else}
      <p class="muted">No Jira site is connected</p>
    {/if}
  {:else}
    <ul class="sites" aria-label="Jira sites to follow from">
      {#each sites as connected (connected.id)}
        <li>
          <span class="name">{connected.site}</span>
          <JiraFollowPicker siteId={connected.id} site={connected.site} />
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .jira {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
  }

  .source {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  .quiet-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    text-decoration: underline;
  }

  .sites {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--density-row-block) var(--density-row-inline);
    min-width: 0;
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }
</style>
