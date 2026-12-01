<script lang="ts">
  import type { SourceSync } from '#lib/objectives/sync/objective-sync-status.ts';

  let { sources }: { sources: readonly SourceSync[] } = $props();
</script>

<ul class="sources" aria-label="Last synced">
  {#each sources as source (source.provider)}
    <li class="source">
      <span class="name">{source.label}</span>
      <ul class="connections">
        {#each source.connections as connection (connection.id)}
          <li class="connection">
            <span class="login">{connection.login}</span>
            <span class="synced">{connection.synced}</span>
            {#if connection.notice !== null}
              <span class="notice" role="status">{connection.notice}</span>
            {/if}
          </li>
        {/each}
      </ul>
    </li>
  {/each}
</ul>

<style>
  .sources {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .source {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .connections {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .connection {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .login {
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
  }

  .notice {
    padding: 0 var(--space-2);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    color: var(--warn);
  }
</style>
