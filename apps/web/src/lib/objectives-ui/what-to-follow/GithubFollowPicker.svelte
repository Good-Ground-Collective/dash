<script lang="ts">
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { GithubProject } from '#lib/api/github-project-follows/github-project-follow-contracts.ts';
  import { HttpGithubProjectFollows } from '#lib/api/github-project-follows/github-project-follows.ts';
  import {
    GithubProjectFollowFlow,
    type GithubProjectFollowOutcome,
  } from '#lib/connections/github-project-follow-flow.ts';
  import { personalAccountNote } from '#lib/connections/owned-connection-rows.ts';
  import { GithubFollowCount } from '#lib/objectives/github-follow-count.ts';

  let { connectionId, account }: { connectionId: string; account: string } =
    $props();

  const flow = new GithubProjectFollowFlow({
    follows: HttpGithubProjectFollows.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let followed = $state<GithubProject[] | null>(null);
  let loadFailed = $state(false);
  let projects = $state<GithubProject[] | null>(null);
  let nextCursor = $state<string | null>(null);
  let unreadable = $state(false);
  let listing = $state(false);
  let busy = $state(false);
  let problem = $state<string | null>(null);
  let changed = $state(false);

  const followedIds = $derived(new Set(followed?.map(({ id }) => id)));

  const settle = (outcome: GithubProjectFollowOutcome) => {
    if (outcome.kind === 'follows') {
      followed = outcome.follows;
    } else if (outcome.kind === 'unreadable') {
      unreadable = true;
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
    } else if (outcome.kind === 'signed-out') {
      problem = 'Your session ended. Sign in again to change what you follow.';
    }
  };

  const change = async (work: () => Promise<GithubProjectFollowOutcome>) => {
    if (busy) return;
    busy = true;
    problem = null;
    changed = false;
    const outcome = await work();
    settle(outcome);
    changed = outcome.kind === 'follows';
    busy = false;
  };

  const list = async (after?: string) => {
    listing = true;
    const outcome = await flow.projects({ id: connectionId, after });
    listing = false;
    if (outcome.kind === 'projects') {
      projects = [...(projects ?? []), ...outcome.page.projects];
      nextCursor = outcome.page.nextCursor;
    } else {
      settle(outcome);
    }
  };

  onMount(() => {
    void flow.load({ id: connectionId }).then((outcome) => {
      loadFailed = outcome.kind !== 'follows';
      settle(outcome);
    });
    void list();
  });
</script>

<details class="follow">
  <summary>
    Choose what to follow
    {#if followed !== null}
      <span class="count">{GithubFollowCount.label(followed.length)}</span>
    {/if}
  </summary>

  <div class="body">
    {#if unreadable}
      <div class="notice" role="status">
        <p>{personalAccountNote}</p>
        <a class="action" href="/settings/github">
          Add a Projects token in Settings → GitHub
        </a>
      </div>
    {:else}
      {#if followed !== null}
        <p class="hint" role="status">
          {#if followed.length === 0}
            You follow nothing on {account}, so Dash is showing its 10 most
            recently updated Projects. Following any Project narrows this to the
            Projects you follow.
          {:else}
            Dash shows only the Projects you follow on {account}. Unfollow them
            all to go back to its 10 most recently updated Projects.
          {/if}
        </p>
      {/if}

      <h4>Followed</h4>
      {#if followed === null}
        {#if !loadFailed}
          <p class="muted" role="status">Checking what you follow…</p>
        {/if}
      {:else if followed.length === 0}
        <p class="muted">You follow no Project on this connection yet.</p>
      {:else}
        <ul class="projects" aria-label="Followed on {account}">
          {#each followed as project (project.id)}
            <li>
              <div class="project">
                <span class="title">{project.title}</span>
                <span class="where">{project.owner} #{project.number}</span>
              </div>
              <button
                class="auth-button quiet"
                type="button"
                disabled={busy}
                onclick={() => {
                  void change(async () =>
                    flow.unfollow({ id: connectionId, projectId: project.id }),
                  );
                }}
              >
                Unfollow<span class="visually-hidden"> {project.title}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      <h4>Projects {account} can read</h4>
      {#if projects === null}
        {#if listing}
          <p class="muted" role="status">Listing Projects…</p>
        {/if}
      {:else if projects.length === 0}
        <p class="muted">No Projects on {account} can be read yet.</p>
      {:else}
        <ul class="projects" aria-label="Projects on {account}">
          {#each projects as project (project.id)}
            <li>
              <div class="project">
                <span class="title">{project.title}</span>
                <span class="where">{project.owner} #{project.number}</span>
                {#if followedIds.has(project.id)}
                  <span class="mark">Followed</span>
                {/if}
              </div>
              {#if followedIds.has(project.id)}
                <button
                  class="auth-button quiet"
                  type="button"
                  disabled={busy}
                  onclick={() => {
                    void change(async () =>
                      flow.unfollow({
                        id: connectionId,
                        projectId: project.id,
                      }),
                    );
                  }}
                >
                  Unfollow<span class="visually-hidden"> {project.title}</span>
                </button>
              {:else}
                <button
                  class="auth-button"
                  type="button"
                  disabled={busy}
                  onclick={() => {
                    void change(async () =>
                      flow.follow({ id: connectionId, project }),
                    );
                  }}
                >
                  Follow<span class="visually-hidden"> {project.title}</span>
                </button>
              {/if}
            </li>
          {/each}
        </ul>
        {#if nextCursor !== null}
          <button
            class="auth-button quiet more"
            type="button"
            disabled={listing}
            onclick={() => {
              void list(nextCursor ?? undefined);
            }}
          >
            {listing ? 'Listing…' : 'Show older Projects'}
          </button>
        {/if}
      {/if}

      <div role="status" class="region">
        {#if changed}
          <p class="saved">
            Saved. Dash reads this connection again shortly, and the objectives
            list updates after that sync.
          </p>
        {/if}
      </div>

      <div role="alert" class="region">
        {#if problem !== null}
          <p class="auth-error">{problem}</p>
        {/if}
      </div>
    {/if}
  </div>
</details>

<style>
  .follow {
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
  .where {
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
  .where,
  .mark {
    font-size: var(--font-size-sm);
  }

  .mark {
    color: var(--ink);
    font-weight: var(--font-weight-medium);
  }

  .notice {
    display: grid;
    justify-items: start;
    gap: var(--space-2);
    padding: var(--space-3);
    border: var(--border-hairline) dashed var(--line);
    border-radius: var(--radius-control);
  }

  .action {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    text-decoration: underline;
  }

  .projects {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .projects li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .projects li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .project {
    display: flex;
    flex: 1 1 12rem;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
  }

  .title {
    flex: 1 1 100%;
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .more {
    justify-self: start;
  }

  .region:empty {
    display: none;
  }
</style>
