<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import {
    type JiraSite,
    jiraTokenPageUrl,
  } from '#lib/api/jira-sites/jira-site-contracts.ts';
  import { HttpJiraSites } from '#lib/api/jira-sites/jira-sites.ts';
  import {
    JiraSiteFlow,
    type JiraSiteOutcome,
  } from '#lib/connections/jira-site-flow.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  const flow = new JiraSiteFlow({
    sites: HttpJiraSites.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const management = getConnectionManagement();

  let sites = $state<JiraSite[] | null>(null);
  let site = $state('');
  let email = $state('');
  let token = $state('');
  let busy = $state(false);
  let mounted = $state(false);
  let problem = $state<string | null>(null);
  let inputRefused = $state(false);
  let added = $state<string | null>(null);
  let confirming = $state<string | null>(null);

  const settle = (outcome: JiraSiteOutcome) => {
    if (outcome.kind === 'sites') {
      sites = outcome.sites;
      added = outcome.added;
      if (outcome.added !== null) {
        site = '';
        email = '';
        token = '';
      }
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
      inputRefused = outcome.aboutInput;
    } else {
      problem = 'Your session ended. Sign in again to change your Jira sites.';
    }
  };

  const run = async (work: () => Promise<JiraSiteOutcome>) => {
    if (busy) return;
    busy = true;
    problem = null;
    inputRefused = false;
    added = null;
    confirming = null;
    settle(await work());
    busy = false;
  };

  onMount(() => {
    mounted = true;
    void flow.load().then((outcome) => {
      if (outcome.kind === 'sites') {
        sites = outcome.sites;
      } else if (outcome.kind === 'problem') {
        problem = outcome.message;
      }
    });
  });
</script>

<section class="panel" aria-labelledby="jira-sites-title">
  <header>
    <h2 id="jira-sites-title">Jira sites</h2>
    {#if management.allowed}
      <p class="muted">
        Atlassian sites Dash reads with an API token of yours. Access is
        read-only, and Dash keeps each token encrypted and never shows it again.
      </p>
    {/if}
  </header>

  {#if sites === null}
    <p class="muted" role="status">Checking for Jira sites…</p>
  {:else if sites.length === 0}
    <p class="muted">No Jira sites are connected yet.</p>
  {:else}
    <ul class="list" aria-label="Jira sites">
      {#each sites as connected (connected.id)}
        <li>
          <div class="who">
            <span class="name">{connected.site}</span>
            <span class="detail">
              {connected.accountName} · token ending {connected.token.lastFour}
            </span>
            <span class="detail">
              Checked {RelativeTime.since(new Date(connected.checkedAt))}
            </span>
          </div>
          {#if management.allowed && confirming === connected.id}
            <div
              class="confirm"
              role="group"
              aria-label="Remove {connected.site}"
            >
              <span class="detail">Remove it and its token?</span>
              <button
                class="auth-button danger"
                type="button"
                disabled={busy}
                onclick={() => {
                  void run(async () => flow.remove({ id: connected.id }));
                }}
              >
                Remove<span class="visually-hidden"> {connected.site}</span>
              </button>
              <button
                class="auth-button quiet"
                type="button"
                disabled={busy}
                onclick={() => {
                  confirming = null;
                }}
              >
                Keep<span class="visually-hidden"> {connected.site}</span>
              </button>
            </div>
          {:else if management.allowed}
            <button
              class="auth-button quiet"
              type="button"
              disabled={busy}
              onclick={() => {
                confirming = connected.id;
              }}
            >
              Remove site<span class="visually-hidden"> {connected.site}</span>
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if management.allowed}
    <form
      class="form"
      aria-labelledby="jira-add-title"
      onsubmit={(event) => {
        event.preventDefault();
        void run(async () => flow.add({ site, email, token }));
      }}
    >
      <h3 id="jira-add-title">Add a site</h3>
      <a
        class="quiet-link"
        href={jiraTokenPageUrl}
        target="_blank"
        rel="noreferrer"
      >
        Create an API token on Atlassian<span class="visually-hidden">
          (opens Atlassian)
        </span>
      </a>

      <div class="auth-field">
        <label for="jira-site">Site</label>
        <input
          id="jira-site"
          type="text"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="example.atlassian.net"
          aria-invalid={inputRefused}
          aria-describedby="jira-site-hint"
          bind:value={site}
        />
        <span class="hint" id="jira-site-hint">
          The address you sign in at, or just its first part.
        </span>
      </div>
      <div class="auth-field">
        <label for="jira-email">Atlassian email</label>
        <input
          id="jira-email"
          type="email"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="you@example.com"
          aria-invalid={inputRefused}
          bind:value={email}
        />
      </div>
      <div class="auth-field">
        <label for="jira-token">API token</label>
        <input
          id="jira-token"
          type="password"
          class="mono"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          aria-invalid={inputRefused}
          aria-describedby="jira-token-hint"
          bind:value={token}
        />
        <span class="hint" id="jira-token-hint">
          Paste it here once. It must be a classic API token: tokens made with
          “Create API token with scopes” aren’t supported. Dash checks it with
          Atlassian before keeping it.
        </span>
      </div>
      <div class="actions">
        <button class="auth-button" type="submit" disabled={busy || !mounted}>
          Add site
        </button>
      </div>
    </form>
  {/if}

  <div role="alert" class="region">
    {#if problem !== null}
      <p class="auth-error">{problem}</p>
    {/if}
  </div>
  <div role="status" class="region">
    {#if added !== null}
      <p class="saved">Added {added}. Dash reads its Jira with your token.</p>
    {/if}
  </div>
</section>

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

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .muted,
  .detail {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .detail,
  .saved {
    font-size: var(--font-size-sm);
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
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .who {
    display: grid;
    flex: 1 1 12rem;
    gap: 2px;
    min-width: 0;
  }

  .name,
  .detail {
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  .confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .form {
    display: grid;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .region:empty {
    display: none;
  }

  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .quiet-link:hover {
    color: var(--ink);
  }

  .auth-field input {
    min-width: 0;
  }
</style>
