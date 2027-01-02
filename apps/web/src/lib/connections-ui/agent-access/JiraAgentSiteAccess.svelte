<script lang="ts">
  import { tick } from 'svelte';
  import type {
    JiraAgentAccessList,
    JiraAgentSite,
  } from '#lib/api/jira-agent-access/jira-agent-access-contracts.ts';
  import type {
    JiraAgentAccessChange,
    JiraAgentAccessFlow,
  } from '#lib/connections/agent-access/jira-agent-access-flow.ts';
  import { JiraAgentStandings } from '#lib/connections/agent-access/jira-agent-standings.ts';
  import JiraAppRow from '#lib/connections-ui/agent-access/JiraAppRow.svelte';
  import JiraServiceAccountRow from '#lib/connections-ui/agent-access/JiraServiceAccountRow.svelte';

  /** One site's app and service account. One change runs at a time. */
  let {
    site,
    installUrl,
    flow,
    manageable,
    onlisted,
    onrefused,
    ongone,
  }: {
    site: JiraAgentSite;
    installUrl: string | null;
    flow: JiraAgentAccessFlow;
    manageable: boolean;
    onlisted: (list: JiraAgentAccessList) => void;
    onrefused: () => void;
    /** The site left the list while it held the focus. */
    ongone: () => void;
  } = $props();

  type Login = 'Dash app' | 'Service account';

  const headingId = $props.id();

  let busy = $state(false);
  let refusal = $state<{ login: Login; message: string } | null>(null);
  let adding = $state(false);
  let element = $state<HTMLDivElement>();
  let heading = $state<HTMLHeadingElement>();

  const focusIsUnclaimed = (): boolean => {
    const focused = document.activeElement;
    return (
      focused === null ||
      focused === document.body ||
      element?.contains(focused) === true
    );
  };

  /** A button that ran or went away leaves focus on the page's body. */
  const refocus = async (login: Login): Promise<void> => {
    const gone = ongone;
    await tick();
    const target =
      element?.querySelector<HTMLElement>(
        `[aria-label="${login}"] :is(input, button, a[href])`,
      ) ?? heading;
    if (target?.isConnected === true) target.focus();
    else gone();
  };

  const settle = (login: Login, outcome: JiraAgentAccessChange): void => {
    if (outcome.kind === 'changed') {
      if (login === 'Service account') adding = false;
      if (outcome.list === null) {
        refusal = { login, message: 'Dash couldn’t read the list again.' };
      } else {
        onlisted(outcome.list);
      }
      return;
    }
    if (outcome.kind === 'signed-out') {
      refusal = { login, message: 'Your session ended.' };
      return;
    }
    refusal = { login, message: outcome.message };
    onrefused();
  };

  const run = async (
    login: Login,
    change: (props: { site: string }) => Promise<JiraAgentAccessChange>,
  ): Promise<void> => {
    if (busy) return;
    busy = true;
    refusal = null;

    const outcome = await change({ site: site.site });
    const moveFocus = focusIsUnclaimed();
    busy = false;
    settle(login, outcome);
    if (moveFocus) await refocus(login);
  };

  const close = async (): Promise<void> => {
    adding = false;
    refusal = null;
    await refocus('Service account');
  };
</script>

<div class="site" role="group" aria-labelledby={headingId} bind:this={element}>
  <div>
    <h3 id={headingId} tabindex="-1" bind:this={heading}>{site.site}</h3>
    <p class="summary">{JiraAgentStandings.summary(site)}</p>
  </div>
  <ul>
    <JiraAppRow
      {site}
      {installUrl}
      {manageable}
      {busy}
      refusal={refusal?.login === 'Dash app' ? refusal.message : null}
      onconnect={() =>
        void run('Dash app', async (props) => flow.connectApp(props))}
      ondisconnect={() =>
        void run('Dash app', async (props) => flow.disconnectApp(props))}
    />
    <JiraServiceAccountRow
      {site}
      {manageable}
      {busy}
      {adding}
      refusal={refusal?.login === 'Service account' ? refusal.message : null}
      onopen={() => {
        refusal = null;
        adding = true;
      }}
      onclose={() => void close()}
      onadd={(credentials) =>
        void run('Service account', async (props) =>
          flow.addServiceAccount({ ...props, ...credentials }),
        )}
      oncheck={() =>
        void run('Service account', async (props) =>
          flow.checkServiceAccount(props),
        )}
      onremove={() =>
        void run('Service account', async (props) =>
          flow.removeServiceAccount(props),
        )}
    />
  </ul>
</div>

<style>
  .site {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .summary {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  ul > :global(li + li) {
    border-top: var(--border-hairline) solid var(--line);
  }
</style>
