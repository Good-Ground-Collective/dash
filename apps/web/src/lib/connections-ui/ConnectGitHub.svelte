<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
  import type { ConnectableAccount } from '#lib/api/github-account-contracts.ts';
  import type { GithubAccountReads } from '#lib/api/github-accounts.ts';
  import {
    ConnectGithubFlow,
    type ConnectGithubState,
  } from '#lib/connections/connect-github-flow.ts';
  import type { ConnectResult } from '#lib/connections/connect-results.ts';
  import { GithubAccountRows } from '#lib/connections/github-account-rows.ts';
  import {
    type OrganizationLookupOutcome,
    OrganizationRequestFlow,
  } from '#lib/connections/organization-request-flow.ts';
  import ConnectResultBanner from '#lib/connections-ui/ConnectResultBanner.svelte';
  import GithubMark from '#lib/connections-ui/GithubMark.svelte';
  import GithubAccountRow from '#lib/connections-ui/GithubAccountRow.svelte';
  import RequestOrganization from '#lib/connections-ui/RequestOrganization.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    accounts,
    returnTo,
    result = null,
  }: {
    accounts: GithubAccountReads;
    /** The web path GitHub's redirects come back to, such as `/setup/github`. */
    returnTo: string;
    /** What the last trip to GitHub did, shown above the list. */
    result?: ConnectResult | null;
  } = $props();

  const management = getConnectionManagement();

  let flow = $derived(new ConnectGithubFlow({ accounts, returnTo }));
  let requests = $derived(new OrganizationRequestFlow({ accounts, returnTo }));

  let current = $state<ConnectGithubState>(ConnectGithubFlow.start());
  let busy = $state(false);
  let summary = $state('');
  let region = $state<HTMLElement>();

  /** Organisations the person looked up, shown until the list itself has them. */
  let lookedUp = $state.raw<ConnectableAccount[]>([]);

  let listed = $derived(
    current.state === 'linked'
      ? OrganizationRequestFlow.withLookedUp({
          accounts: current.accounts,
          lookedUp,
        })
      : [],
  );
  let rows = $derived(listed.map((entry) => GithubAccountRows.view(entry)));

  const addLookedUp = (entry: ConnectableAccount) => {
    lookedUp = [
      ...lookedUp.filter(
        ({ account }) => account.externalId !== entry.account.externalId,
      ),
      entry,
    ];
    summary = `${entry.account.login} added to the list.`;
  };

  const restart = (
    outcome: Exclude<OrganizationLookupOutcome, { kind: 'found' | 'problem' }>,
  ) => {
    current =
      outcome.kind === 'authorize'
        ? { state: 'authorize', authorizeUrl: outcome.authorizeUrl }
        : { state: 'signed-out' };
  };

  /**
   * Loads the list, shows it and announces it, then, while the list shown is linked, looks
   * the looked-up organisations up again so their install links are fresh. A quiet reload,
   * as when the tab comes back into view, keeps what's shown until the answer arrives, and
   * if it fails the links beside that list are still refreshed. After Try again, focus
   * moves to the list so it's announced.
   */
  const load = async (props: { quiet: boolean; refocus: boolean }) => {
    if (busy) return;
    busy = true;
    if (!props.quiet) current = ConnectGithubFlow.start();

    const before = lookedUp;
    const next = await flow.load();
    if (!(props.quiet && next.state === 'failed')) current = next;

    summary = ConnectGithubFlow.summary(current);
    if (props.refocus && current.state !== 'failed') {
      await tick();
      region?.focus();
    }

    if (current.state === 'linked' && before.length > 0) {
      const refreshed = await requests.refresh(before);
      lookedUp = OrganizationRequestFlow.withRefreshed({
        before,
        refreshed,
        current: lookedUp,
      });
    }
    busy = false;
  };

  /** Links expire after ten minutes, and an install made in another tab should show up. */
  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible' && current.state !== 'loading') {
      void load({ quiet: true, refocus: false });
    }
  };

  onMount(() => {
    void load({ quiet: false, refocus: false });
  });
</script>

<svelte:document onvisibilitychange={refreshWhenVisible} />

<div class="connect">
  <ConnectResultBanner {result} />
  <p class="visually-hidden" role="status">{summary}</p>

  <section
    class="accounts"
    aria-label="GitHub accounts"
    aria-busy={current.state === 'loading'}
    tabindex="-1"
    bind:this={region}
  >
    {#if current.state === 'loading'}
      <p class="muted">Loading your GitHub accounts…</p>
    {:else if current.state === 'authorize'}
      <a class="auth-button" href={current.authorizeUrl}>
        <GithubMark size={16} />
        Connect GitHub
      </a>
      {#if management.allowed}
        <p class="hint">
          GitHub asks you to authorize Dash, then you choose the accounts it can
          read.
        </p>
      {/if}
    {:else if current.state === 'linked'}
      {#if rows.length > 0}
        <ul class="list">
          {#each rows as row (row.login)}
            <GithubAccountRow {row} canManage={management.allowed} />
          {/each}
        </ul>
      {:else}
        <p class="muted">GitHub didn’t list any accounts yet.</p>
      {/if}
      {#if management.allowed}
        <a class="auth-button quiet add" href={current.addAccountUrl}>
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add another account
        </a>
        <p class="hint">
          GitHub lists every account you can install the app on. Where you’re a
          member, you can ask an owner to install it.
        </p>
      {/if}
    {:else if current.state === 'signed-out'}
      <p class="auth-error" role="alert">
        Your Dash session ended. Sign in to continue.
      </p>
      <a class="auth-button quiet" href="/sign-in">Sign in</a>
    {:else}
      <p class="auth-error" role="alert">{current.error}</p>
      <button
        class="auth-button quiet"
        type="button"
        disabled={busy}
        onclick={() => load({ quiet: false, refocus: true })}
      >
        Try again
      </button>
    {/if}
  </section>

  {#if current.state === 'linked' && management.allowed}
    <RequestOrganization
      flow={requests}
      {listed}
      suggestions={current.suggestions}
      onfound={addLookedUp}
      onrestart={restart}
    />
  {/if}
</div>

<style>
  .connect,
  .accounts {
    display: grid;
    gap: var(--space-3);
  }

  .accounts:focus {
    outline: none;
  }

  .list {
    margin: 0;
    padding: 0;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    list-style: none;
  }

  a.auth-button {
    text-decoration: none;
  }

  .add {
    justify-self: start;
  }

  .hint,
  .muted {
    font-size: var(--font-size-xs);
    line-height: var(--line-height-body);
    color: var(--ink-muted);
  }

  .muted {
    font-size: var(--font-size-sm);
  }
</style>
