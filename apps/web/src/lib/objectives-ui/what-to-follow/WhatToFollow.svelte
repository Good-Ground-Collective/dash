<script lang="ts">
  import JiraFollowSites from '#lib/objectives-ui/what-to-follow/JiraFollowSites.svelte';
</script>

<section class="follow" aria-labelledby="what-to-follow-title">
  <header>
    <h2 id="what-to-follow-title">What to follow</h2>
    <p class="muted">
      Pick the work Dash tracks as objectives. Connections to each tracker live
      in Settings.
    </p>
  </header>

  <JiraFollowSites />
</section>

<style>
  .follow {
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

  .muted {
    margin-top: var(--space-1);
    color: var(--ink-muted);
  }
</style>
