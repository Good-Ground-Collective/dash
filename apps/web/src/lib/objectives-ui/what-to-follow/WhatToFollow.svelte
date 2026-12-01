<script lang="ts">
  import type { GithubFollowConnectionsState } from '#lib/objectives/github-follow-connections.ts';
  import GithubFollowConnections from '#lib/objectives-ui/what-to-follow/GithubFollowConnections.svelte';
  import JiraFollowSites from '#lib/objectives-ui/what-to-follow/JiraFollowSites.svelte';

  let {
    githubConnections,
  }: { githubConnections: GithubFollowConnectionsState } = $props();
</script>

<div class="follow">
  <GithubFollowConnections connections={githubConnections} />
  <JiraFollowSites />
</div>

<style>
  .follow {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }
</style>
