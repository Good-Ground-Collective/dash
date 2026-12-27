<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { ConnectableAccount } from '#lib/api/github-account-contracts.ts';
  import { HttpGithubAccounts } from '#lib/api/github-accounts.ts';
  import { HttpProjectsTokens } from '#lib/api/projects-tokens/projects-tokens.ts';
  import { connectGithubPath } from '#lib/auth/onboarding-route.ts';
  import { ConnectionStates } from '#lib/connections/connection-states.ts';
  import type { ConnectResult } from '#lib/connections/connect-results.ts';
  import { ConnectGithubFlow } from '#lib/connections/connect-github-flow.ts';
  import { OwnedConnectionRows } from '#lib/connections/owned-connection-rows.ts';
  import ConnectionPill from '#lib/connections-ui/ConnectionPill.svelte';
  import GithubGuestsSection from '#lib/connections-ui/GithubGuestsSection.svelte';
  import GithubLinkedAccountRow from '#lib/connections-ui/GithubLinkedAccountRow.svelte';
  import ConnectResultBanner from '#lib/connections-ui/ConnectResultBanner.svelte';
  import ProjectsTokenSection from '#lib/connections-ui/ProjectsTokenSection.svelte';
  import { ConnectResultFromAddressBar } from '#lib/connections-ui/connect-result-from-address-bar.ts';
  import type { GithubFeedState } from '#lib/github-feed/feed-view.ts';
  import { githubIntegrationSection } from '#lib/settings/settings-sections.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let { github }: { github: GithubFeedState | null } = $props();

  const management = getConnectionManagement();

  let accounts = $state<ConnectableAccount[]>([]);
  let linkedLogin = $state<string | null>(null);
  let connectLink = $state<HTMLAnchorElement>();
  /** Whether Dash holds no usable GitHub grant for the person, so they have an account to link. */
  let unlinked = $state(false);
  let loadError = $state<string | null>(null);
  let addAccountUrl = $state<string | null>(null);
  let result = $state<ConnectResult | null>(null);

  const githubAccounts = HttpGithubAccounts.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const flow = new ConnectGithubFlow({
    accounts: githubAccounts,
    returnTo: githubIntegrationSection.href,
  });

  const projectsTokens = HttpProjectsTokens.inBrowser({
    baseUrl: API_BASE_URL,
  });

  let rows = $derived(
    github?.status === 'loaded'
      ? OwnedConnectionRows.rows({
          connections: github.feed.connections,
          accounts,
        })
      : [],
  );

  /** The row's button goes with the link, so focus it held moves to the way back. */
  const showUnlinked = async (props: { moveFocus: boolean }): Promise<void> => {
    result = null;
    linkedLogin = null;
    accounts = [];
    addAccountUrl = null;
    unlinked = true;
    await tick();
    if (props.moveFocus) connectLink?.focus();
  };

  onMount(() => {
    ConnectResultFromAddressBar.show((found) => {
      result = found;
    });
    void flow.load().then((loaded) => {
      unlinked = loaded.state === 'authorize';
      if (loaded.state === 'failed') loadError = loaded.error;
      if (loaded.state !== 'linked') return;
      accounts = loaded.accounts;
      addAccountUrl = loaded.addAccountUrl;
      linkedLogin = loaded.login;
    });
  });
</script>

<section class="panel" aria-labelledby="connections-title">
  <header>
    <h2 id="connections-title">Accounts</h2>
  </header>

  <ConnectResultBanner {result} />

  {#if linkedLogin !== null}
    <GithubLinkedAccountRow
      login={linkedLogin}
      unlink={async () => flow.unlink({ accounts: githubAccounts })}
      onUnlinked={(answer) => {
        void showUnlinked(answer);
      }}
    />
  {/if}

  {#if github?.status !== 'loaded'}
    <p class="muted">
      Mission Control didn’t list your connections. Reload to try again.
    </p>
  {:else if rows.length === 0}
    <p class="muted">No GitHub accounts are connected yet.</p>
  {:else}
    <ul class="list" aria-label="GitHub installs">
      {#each rows as row (row.id)}
        <li>
          <ConnectionPill state={ConnectionStates.of(row)} />
          <div class="who">
            <span class="login">{row.login}</span>
            <span class="detail" class:stale={row.stale}>{row.synced}</span>
            {#if row.error !== null}
              <span class="error">{row.error}</span>
            {/if}
          </div>
          {#if row.manageUrl !== null && management.allowed}
            <a class="quiet-link" href={row.manageUrl}>
              Manage on GitHub<span class="visually-hidden"> {row.login}</span>
            </a>
          {/if}
          {#if row.personal}
            <ProjectsTokenSection
              connectionId={row.id}
              login={row.login}
              tokens={projectsTokens}
              canManage={management.allowed}
            />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if unlinked || (management.allowed && github?.status === 'loaded' && rows.length === 0)}
    <div class="actions">
      <a class="auth-button" href={connectGithubPath} bind:this={connectLink}>
        Connect GitHub
      </a>
    </div>
  {:else if management.allowed}
    <div class="actions">
      <a
        class="auth-button quiet"
        href={OwnedConnectionRows.addAccountHref(addAccountUrl)}
      >
        Add another account
      </a>
    </div>
  {/if}

  {#if loadError !== null}
    <p class="auth-error" role="alert">{loadError}</p>
  {/if}

  <GithubGuestsSection
    connections={github?.status === 'loaded' ? github.feed.connections : []}
  />
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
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

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .who {
    display: grid;
    flex: 1 1 10rem;
    gap: 2px;
    min-width: 0;
  }

  .login {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .detail,
  .error {
    font-size: var(--font-size-sm);
  }

  .detail {
    color: var(--ink-muted);
  }

  .stale,
  .error {
    color: var(--warn);
  }

  .error {
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  a.auth-button {
    text-decoration: none;
  }

  .quiet-link {
    display: inline-flex;
    align-items: center;
    margin-left: auto;
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .quiet-link:hover {
    color: var(--ink);
  }
</style>
