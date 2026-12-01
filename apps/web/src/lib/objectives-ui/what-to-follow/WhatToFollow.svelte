<script lang="ts">
  import GithubFollowSites from '#lib/objectives-ui/what-to-follow/GithubFollowSites.svelte';
  import JiraFollowSites from '#lib/objectives-ui/what-to-follow/JiraFollowSites.svelte';

  let {
    githubConnections,
  }: {
    githubConnections: readonly { id: string; accountLogin: string }[];
  } = $props();
</script>

<div class="follow">
  <GithubFollowSites connections={githubConnections} />
  <JiraFollowSites />
</div>

<style>
  .follow {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }
</style>
