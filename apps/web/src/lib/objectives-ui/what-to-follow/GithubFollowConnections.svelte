<script lang="ts">
  import { connectGithubPath } from '#lib/auth/onboarding-route.ts';
  import type { GithubFollowConnectionsState } from '#lib/objectives/github-follow-connections.ts';
  import GithubFollowPicker from '#lib/objectives-ui/what-to-follow/GithubFollowPicker.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let { connections }: { connections: GithubFollowConnectionsState } = $props();

  const management = getConnectionManagement();
</script>

<div class="github" role="group" aria-labelledby="follow-github-title">
  <h3 class="source" id="follow-github-title">GitHub</h3>

  {#if connections.status === 'failed'}
    <p class="muted">
      Your GitHub connections could not be loaded. Reload the page to try again.
    </p>
  {:else if connections.connections.length === 0}
    {#if management.allowed}
      <p class="muted">
        No GitHub account is connected, so there is nothing to follow yet.
        <a class="quiet-link" href={connectGithubPath}>Connect GitHub</a>.
      </p>
    {:else}
      <p class="muted">No GitHub account is connected</p>
    {/if}
  {:else}
    <ul class="accounts" aria-label="GitHub connections to follow from">
      {#each connections.connections as connection (connection.id)}
        <li>
          <span class="name">{connection.accountLogin}</span>
          <GithubFollowPicker
            connectionId={connection.id}
            account={connection.accountLogin}
          />
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .github {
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

  .accounts {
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
