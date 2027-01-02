<script lang="ts">
  import type { JiraLoginStanding } from '#lib/connections/agent-access/jira-agent-standings.ts';

  /** What is wrong with a login, or what it may not do. */
  let { standing }: { standing: JiraLoginStanding } = $props();
</script>

{#if standing.problem !== null}
  <span class="detail">{standing.problem}</span>
{/if}
{#if standing.missing.length > 0}
  <span class="detail">Lacks {standing.missing.join(', ')}</span>
{/if}

<style>
  .detail {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }
</style>
