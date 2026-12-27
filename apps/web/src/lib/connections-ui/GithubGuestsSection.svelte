<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';
  import {
    type GithubGuest,
    githubClassicTokenPageUrl,
  } from '#lib/api/github-guests/github-guest-contracts.ts';
  import { HttpGithubGuests } from '#lib/api/github-guests/github-guests.ts';
  import { ConnectionStates } from '#lib/connections/connection-states.ts';
  import { GithubGuestExpiry } from '#lib/connections/github-guest-expiry.ts';
  import {
    GithubGuestFlow,
    type GithubGuestOutcome,
  } from '#lib/connections/github-guest-flow.ts';
  import ConnectionPill from '#lib/connections-ui/ConnectionPill.svelte';
  import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let { connections }: { connections: readonly GithubFeedConnection[] } =
    $props();

  const flow = new GithubGuestFlow({
    guests: HttpGithubGuests.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const management = getConnectionManagement();

  let guests = $state<GithubGuest[] | null>(null);
  let organization = $state('');
  let token = $state('');
  let busy = $state(false);
  let mounted = $state(false);
  let problem = $state<string | null>(null);
  let inputRefused = $state(false);
  let added = $state<string | null>(null);
  let warning = $state<string | null>(null);
  let confirming = $state<string | null>(null);

  let readStatus = $derived(
    new Map(
      connections
        .filter((connection) => connection.kind === 'guest')
        .map((connection) => [
          connection.id,
          GithubFeedView.statusOf(connection),
        ]),
    ),
  );

  const settle = (outcome: GithubGuestOutcome) => {
    if (outcome.kind === 'guests') {
      guests = outcome.guests;
      added = outcome.added;
      warning = outcome.warning;
      if (outcome.added !== null) {
        organization = '';
        token = '';
      }
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
      inputRefused = outcome.aboutInput;
    } else {
      problem = 'Your session ended. Sign in again to change your tokens.';
    }
  };

  const run = async (work: () => Promise<GithubGuestOutcome>) => {
    if (busy) return;
    busy = true;
    problem = null;
    inputRefused = false;
    added = null;
    warning = null;
    confirming = null;
    settle(await work());
    busy = false;
  };

  onMount(() => {
    mounted = true;
    void flow.load().then((outcome) => {
      if (outcome.kind === 'guests') {
        guests = outcome.guests;
      } else if (outcome.kind === 'problem') {
        problem = outcome.message;
      }
    });
  });
</script>

<section class="guests" aria-labelledby="github-guests-title">
  <header>
    <h3 id="github-guests-title">Guest access</h3>
  </header>

  {#if guests === null}
    <p class="muted" role="status">Checking for guest tokens…</p>
  {:else if guests.length === 0}
    <p class="muted">No organizations are connected with a token yet.</p>
  {:else}
    <ul class="list" aria-label="Guest organizations">
      {#each guests as guest (guest.id)}
        {@const expiryWarning = GithubGuestExpiry.warning({
          expiresAt: guest.expiresAt,
        })}
        {@const status = readStatus.get(guest.id)}
        <li>
          <ConnectionPill
            state={ConnectionStates.of({
              expired: expiryWarning?.kind === 'expired',
              error: status?.error,
              stale: status?.stale,
            })}
          />
          <div class="who">
            <span class="name">{guest.organization}</span>
            <span class="detail">
              As {guest.viewerLogin} · token ending {guest.token.lastFour}
            </span>
            {#if status !== undefined}
              <span class="detail" class:stale={status.stale}>
                {status.synced}
              </span>
              {#if status.error !== null}
                <span class="problem">{status.error}</span>
              {/if}
            {/if}
            {#if expiryWarning !== null}
              <span class="problem expiry" data-expiry={expiryWarning.kind}>
                {expiryWarning.message}
                {#if management.allowed}
                  {expiryWarning.remedy}
                {/if}
              </span>
            {/if}
            {#if guest.token.fineGrained}
              <span class="problem" data-replace-token>
                {#if management.allowed}
                  Replace with a classic token to see checks.
                {:else}
                  Checks can’t be read with this token.
                {/if}
                {#if guest.reviewAccess !== 'granted'}
                  This token can’t post reviews either.
                {/if}
              </span>
            {:else if guest.reviewAccess === 'missing'}
              <span class="problem" data-review-access-missing>
                This token can’t post reviews.
                {#if management.allowed}
                  Check it has the repo scope and is authorized for
                  {guest.organization} single sign-on, then remove it here and add
                  it again.
                {/if}
              </span>
            {/if}
          </div>
          {#if management.allowed && confirming === guest.id}
            <div
              class="confirm"
              role="group"
              aria-label="Remove {guest.organization}"
            >
              <span class="detail">Remove it and its token?</span>
              <button
                class="auth-button danger"
                type="button"
                disabled={busy}
                onclick={() => {
                  void run(async () => flow.remove({ id: guest.id }));
                }}
              >
                Remove<span class="visually-hidden">
                  {guest.organization}
                </span>
              </button>
              <button
                class="auth-button quiet"
                type="button"
                disabled={busy}
                onclick={() => {
                  confirming = null;
                }}
              >
                Keep<span class="visually-hidden"> {guest.organization}</span>
              </button>
            </div>
          {:else if management.allowed}
            <button
              class="auth-button quiet"
              type="button"
              disabled={busy}
              onclick={() => {
                confirming = guest.id;
              }}
            >
              Remove token<span class="visually-hidden">
                {guest.organization}
              </span>
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if management.allowed}
    <form
      class="form"
      aria-labelledby="github-guest-add-title"
      onsubmit={(event) => {
        event.preventDefault();
        void run(async () => flow.add({ organization, token }));
      }}
    >
      <h4 id="github-guest-add-title">Add a token</h4>
      <a
        class="quiet-link"
        href={githubClassicTokenPageUrl}
        target="_blank"
        rel="noreferrer"
      >
        Create a classic token on GitHub<span class="visually-hidden">
          (opens GitHub)
        </span>
      </a>

      <div class="auth-field">
        <label for="github-guest-organization">Organization</label>
        <input
          id="github-guest-organization"
          type="text"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="acme-widgets"
          aria-invalid={inputRefused}
          bind:value={organization}
        />
      </div>
      <div class="auth-field">
        <label for="github-guest-token">Token</label>
        <input
          id="github-guest-token"
          type="password"
          class="mono"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          aria-invalid={inputRefused}
          bind:value={token}
        />
      </div>
      <div class="actions">
        <button class="auth-button" type="submit" disabled={busy || !mounted}>
          Add token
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
      <p class="saved">
        Added {added}. Dash reads it with your token and shows what you’re
        involved in there.
      </p>
    {/if}
    {#if warning !== null}
      <p class="problem">{warning}</p>
    {/if}
  </div>
</section>

<style>
  .guests {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding-top: var(--space-4);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  h4 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .muted,
  .detail {
    color: var(--ink-muted);
  }

  .detail,
  .problem,
  .saved {
    font-size: var(--font-size-sm);
  }

  .stale,
  .problem {
    color: var(--warn);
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

  .name,
  .detail,
  .problem {
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-medium);
  }

  li > button,
  .confirm {
    margin-left: auto;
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
