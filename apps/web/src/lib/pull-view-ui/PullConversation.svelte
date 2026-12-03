<script lang="ts">
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';
  import RenderedBody from '#lib/pull-view-ui/RenderedBody.svelte';
  import type { PullView } from '#lib/pull-view/pull-view.ts';

  let { view }: { view: PullView } = $props();

  let conversation = $derived(view.conversation);
</script>

{#if conversation !== null}
  <PullPanel
    id="pull-conversation-title"
    panel="conversation"
    title="Conversation"
  >
    {#if conversation.truncated}
      <p class="note">
        GitHub has more on this pull request than Dash shows. See the rest on
        GitHub.
      </p>
    {/if}
    {#if conversation.entries.length === 0}
      <p class="empty">Nobody has commented or reviewed yet.</p>
    {:else}
      <ol class="entries">
        {#each conversation.entries as entry (entry.key)}
          <li class="entry">
            <div class="head">
              <PersonAvatar
                name={entry.author.name}
                avatarUrl={entry.author.avatarUrl}
                size="sm"
                decorative
              />
              <span class="login">{entry.author.name}</span>
              {#if entry.stateLabel !== null}
                <span class="state {entry.tone}">{entry.stateLabel}</span>
              {/if}
              {#if entry.at !== null && entry.when !== null}
                <time datetime={entry.at.toISOString()}>{entry.when}</time>
              {/if}
              <a class="link" href={entry.url} target="_blank" rel="noreferrer">
                {entry.kind === 'review' ? 'Review' : 'Comment'} on GitHub<span
                  class="visually-hidden"
                >
                  (opens GitHub)
                </span>
              </a>
            </div>
            {#if entry.bodyHtml.trim() !== ''}
              <RenderedBody
                cleanHtml={entry.bodyHtml}
                label={`${entry.author.name}'s ${entry.kind}`}
              />
            {/if}
          </li>
        {/each}
      </ol>
    {/if}
  </PullPanel>
{/if}

<style>
  .note,
  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .entries {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .entry {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .entry:not(:first-child),
  .note + .entries .entry:first-child {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    font-size: var(--font-size-sm);
  }

  .login {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  time {
    color: var(--ink-muted);
  }

  .state {
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    background: var(--faint);
    color: var(--ink-muted);
  }

  .state.ok {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .state.warn {
    background: var(--warn-surface);
    color: var(--warn);
  }

  .link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    margin-left: auto;
    color: var(--ink-muted);
  }
</style>
