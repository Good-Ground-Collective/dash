<script lang="ts">
  import { Popover } from 'bits-ui';
  import type { SourceSync } from '#lib/objectives/sync/objective-sync-status.ts';

  let { sources }: { sources: readonly SourceSync[] } = $props();

  let notices = $derived(
    sources.flatMap((source) =>
      source.connections.flatMap((connection) =>
        connection.notice === null
          ? []
          : [
              {
                id: connection.id,
                message: `${connection.login}: ${connection.notice}`,
              },
            ],
      ),
    ),
  );
</script>

<div class="sync">
  <Popover.Root>
    <Popover.Trigger>
      {#snippet child({ props })}
        <button {...props} class="line" type="button">
          <span class="summary">
            {sources.map(({ summary }) => summary).join(', ')}
          </span>
          <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="m6 9 6 6 6-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span class="visually-hidden">, details by connection</span>
        </button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="start" sideOffset={6} collisionPadding={12}>
        {#snippet child({ wrapperProps, props, open: shown })}
          {#if shown}
            <div {...wrapperProps}>
              <div {...props} class="panel">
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
                              <span class="notice">{connection.notice}</span>
                            {/if}
                          </li>
                        {/each}
                      </ul>
                    </li>
                  {/each}
                </ul>
              </div>
            </div>
          {/if}
        {/snippet}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
  {#each notices as notice (notice.id)}
    <span class="notice" role="status">{notice.message}</span>
  {/each}
</div>

<style>
  .sync {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    min-width: 0;
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .line {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    max-width: 100%;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .line:hover {
    background: var(--faint);
    color: var(--ink);
  }

  .summary {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel {
    width: min(22rem, calc(100vw - var(--space-6)));
    padding: var(--space-4);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .sources {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .source {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .connections {
    display: grid;
    gap: var(--space-2);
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
    overflow-wrap: anywhere;
  }
</style>
