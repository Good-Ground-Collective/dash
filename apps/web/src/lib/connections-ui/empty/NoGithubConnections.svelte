<script lang="ts">
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  const management = getConnectionManagement();
</script>

<p class="empty" data-part="no-github-connections">No GitHub connections</p>
{#if management.allowed}
  <a
    class="connect"
    data-part="connect-github"
    href="/settings/integrations/github"
  >
    Connect GitHub
  </a>
{/if}

<style>
  .empty {
    color: var(--ink-muted);
  }

  .connect {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
  }
</style>
