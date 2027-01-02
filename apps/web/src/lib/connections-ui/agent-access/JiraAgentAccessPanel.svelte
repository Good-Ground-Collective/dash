<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';
  import type { JiraAgentAccessList } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
  import type { JiraSite } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import {
    JiraAgentAccessFlow,
    type JiraAgentAccessReading,
  } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
  import { NewestReading } from '#lib/connections/agent-access/newest-reading.ts';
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

  type Shown =
    | { kind: 'listed'; list: JiraAgentAccessList }
    | { kind: 'absent' }
    | { kind: 'problem'; message: string };

  const flow = new JiraAgentAccessFlow({
    access: HttpJiraAgentAccess.inBrowser({ baseUrl: API_BASE_URL }),
  });
  const management = getConnectionManagement();
  const order = new NewestReading();

  let shown = $state.raw<Shown | null>(null);
  let reading = 0;
  let title = $state<HTMLHeadingElement>();

  const connected = $derived(
    sites === null && !unlisted
      ? null
      : (sites ?? [])
          .map(({ site }) => site)
          .sort()
          .join(' '),
  );

  /** A failed read leaves a list already shown as it is. */
  const take = (answer: JiraAgentAccessReading): void => {
    if (answer.kind === 'listed' || answer.kind === 'absent') {
      shown = answer;
    } else if (shown?.kind !== 'listed') {
      shown = {
        kind: 'problem',
        message:
          answer.kind === 'signed-out'
            ? 'Your session ended.'
            : 'Mission Control didn’t send how agents reach Jira.',
      };
    }
  };

  const refresh = async (): Promise<void> => {
    const isNewest = order.ask();
    reading += 1;
    const answer = await flow.read();
    reading -= 1;
    if (isNewest()) take(answer);
  };

  /** A change's list is the newest word, so a read still under way is asked again. */
  const changed = (list: JiraAgentAccessList): void => {
    order.ask()();
    shown = { kind: 'listed', list };
    if (reading > 0) void refresh();
  };

  const takeFocus = async (): Promise<void> => {
    await tick();
    (title ?? document.querySelector<HTMLElement>('main'))?.focus();
  };

  const returned = (): void => {
    if (document.visibilityState === 'visible' && connected !== null) {
      void refresh();
    }
  };

  $effect(() => {
    if (connected !== null) untrack(() => void refresh());
  });
</script>

<svelte:document onvisibilitychange={returned} />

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
              onlisted={changed}
              onrefused={() => void refresh()}
              ongone={() => void takeFocus()}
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
