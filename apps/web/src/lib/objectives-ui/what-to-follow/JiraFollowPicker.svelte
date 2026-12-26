<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onDestroy, onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { JiraWork } from '#lib/api/jira-follows/jira-follow-contracts.ts';
  import { HttpJiraFollows } from '#lib/api/jira-follows/jira-follows.ts';
  import {
    JiraFollowFlow,
    type JiraFollowOutcome,
    minimumJiraSearchLength,
  } from '#lib/connections/jira-follow-flow.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let { siteId, site }: { siteId: string; site: string } = $props();

  const searchDelayMs = 300;
  const flow = new JiraFollowFlow({
    follows: HttpJiraFollows.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const management = getConnectionManagement();

  let followed = $state<JiraWork[] | null>(null);
  let loadFailed = $state(false);
  let matches = $state<JiraWork[] | null>(null);
  let query = $state('');
  let searching = $state(false);
  let busy = $state(false);
  let problem = $state<string | null>(null);
  let changed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latestSearch = 0;

  const followedKeys = $derived(new Set(followed?.map(({ key }) => key)));

  const settle = (outcome: JiraFollowOutcome) => {
    if (outcome.kind === 'follows') {
      followed = outcome.follows;
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
    } else if (outcome.kind === 'signed-out') {
      problem = 'Your session ended. Sign in again to change what you follow.';
    }
  };

  const change = async (work: () => Promise<JiraFollowOutcome>) => {
    if (busy) return;
    busy = true;
    problem = null;
    changed = false;
    const outcome = await work();
    settle(outcome);
    changed = outcome.kind === 'follows';
    busy = false;
  };

  const search = async (text: string) => {
    const ticket = ++latestSearch;
    const outcome = await flow.search({ id: siteId, text });
    if (ticket !== latestSearch) return;
    searching = false;
    if (outcome.kind === 'matches') {
      matches = outcome.matches;
    } else {
      matches = null;
      settle(outcome);
    }
  };

  const typed = () => {
    clearTimeout(timer);
    latestSearch += 1;
    problem = null;
    const text = query.trim();
    if (text.length < minimumJiraSearchLength) {
      matches = null;
      searching = false;
      return;
    }
    searching = true;
    timer = setTimeout(() => {
      void search(text);
    }, searchDelayMs);
  };

  onMount(() => {
    void flow.load({ id: siteId }).then((outcome) => {
      loadFailed = outcome.kind !== 'follows';
      settle(outcome);
    });
  });

  onDestroy(() => {
    clearTimeout(timer);
  });
</script>

<details class="follow">
  <summary>
    {management.allowed ? 'Choose what to follow' : 'Followed'}
    {#if followed !== null}
      <span class="count">({followed.length} followed)</span>
    {/if}
  </summary>

  <div class="body">
    {#if management.allowed}
      <p class="hint">
        Dash reads the ideas and epics you follow on {site}, and the work inside
        them. Nothing else on the site is read.
      </p>

      <h4>Followed</h4>
    {/if}
    {#if followed === null}
      {#if !loadFailed}
        <p class="muted" role="status">Checking what you follow…</p>
      {/if}
    {:else if followed.length === 0}
      <p class="muted">
        {management.allowed
          ? 'You follow nothing on this site yet.'
          : 'Nothing followed'}
      </p>
    {:else}
      <ul class="works" aria-label="Followed on {site}">
        {#each followed as work (work.key)}
          <li>
            <div class="work">
              <span class="key">{work.key}</span>
              <span class="kind">{work.kind}</span>
              <span class="summary">{work.summary}</span>
            </div>
            {#if management.allowed}
              <button
                class="auth-button quiet"
                type="button"
                disabled={busy}
                onclick={() => {
                  void change(async () =>
                    flow.unfollow({ id: siteId, key: work.key }),
                  );
                }}
              >
                Unfollow<span class="visually-hidden"> {work.key}</span>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if management.allowed}
      <div class="auth-field">
        <label for="follow-search-{siteId}">Search ideas and epics</label>
        <input
          id="follow-search-{siteId}"
          type="search"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="A key or words from the title"
          aria-describedby="follow-search-hint-{siteId}"
          bind:value={query}
          oninput={typed}
        />
        <span class="hint" id="follow-search-hint-{siteId}">
          Ideas from Product Discovery projects and epics from any project, at
          most 50 at a time.
        </span>
      </div>

      <div role="status" class="region">
        {#if searching}
          <p class="muted">Searching…</p>
        {:else if matches !== null && matches.length === 0}
          <p class="muted">Nothing on {site} matches “{query.trim()}”.</p>
        {:else if changed}
          <p class="saved">Saved. Dash reads this site again shortly.</p>
        {/if}
      </div>

      {#if matches !== null && matches.length > 0}
        <ul class="works" aria-label="Search results on {site}">
          {#each matches as work (work.key)}
            <li>
              <div class="work">
                <span class="key">{work.key}</span>
                <span class="kind">{work.kind}</span>
                <span class="summary">{work.summary}</span>
              </div>
              {#if followedKeys.has(work.key)}
                <button
                  class="auth-button quiet"
                  type="button"
                  disabled={busy}
                  onclick={() => {
                    void change(async () =>
                      flow.unfollow({ id: siteId, key: work.key }),
                    );
                  }}
                >
                  Unfollow<span class="visually-hidden"> {work.key}</span>
                </button>
              {:else}
                <button
                  class="auth-button"
                  type="button"
                  disabled={busy}
                  onclick={() => {
                    void change(async () => flow.follow({ id: siteId, work }));
                  }}
                >
                  Follow<span class="visually-hidden"> {work.key}</span>
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}

    <div role="alert" class="region">
      {#if problem !== null}
        <p class="auth-error">{problem}</p>
      {/if}
    </div>
  </div>
</details>

<style>
  .follow {
    flex: 1 1 100%;
    min-width: 0;
  }

  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    cursor: pointer;
    font-weight: var(--font-weight-medium);
  }

  .count,
  .muted,
  .hint,
  .kind {
    color: var(--ink-muted);
  }

  .body {
    display: grid;
    gap: var(--space-3);
    padding-top: var(--space-2);
    min-width: 0;
  }

  h4 {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .hint,
  .saved,
  .kind {
    font-size: var(--font-size-sm);
  }

  .works {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .works li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .works li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .work {
    display: flex;
    flex: 1 1 12rem;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
  }

  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .summary {
    flex: 1 1 100%;
    overflow-wrap: anywhere;
  }

  .region:empty {
    display: none;
  }
</style>
