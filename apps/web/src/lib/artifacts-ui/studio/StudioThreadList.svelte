<script lang="ts">
  import type { StudioThread } from '#lib/artifacts/studio/studio-threads.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';

  /** The comments on the artifact, oldest first: who or what each is about, the version it was made on, and what the agent has done about it. A pinned comment shows the text of the element it is pinned to. */
  let {
    threads,
    unreadable,
  }: {
    threads: StudioThread[];
    /** Whether Mission Control could not send the comments, so an empty list is not to be believed. */
    unreadable: boolean;
  } = $props();
</script>

{#if unreadable}
  <p class="empty" data-part="studio-comments-failed">
    {StudioWording.COMMENTS_FAILED}
  </p>
{:else if threads.length === 0}
  <p class="empty" data-part="studio-comments-empty">
    {StudioWording.NO_COMMENTS}
  </p>
{:else}
  <ol class="threads" data-part="studio-threads">
    {#each threads as thread (thread.id)}
      <li class="thread" data-state={thread.state}>
        <span class="badge" data-pinned={thread.pinned} aria-hidden="true">
          {thread.number}
        </span>
        <div class="words">
          <p class="text">{thread.text}</p>
          <p class="meta">
            <span class="on">{thread.on}</span>
            <span class="where">
              {thread.where}{#if thread.snippet !== null}
                · “{thread.snippet}”{/if}
            </span>
          </p>
          <p class="status" data-state={thread.state}>{thread.status}</p>
          {#if thread.detail !== null}
            <p class="detail">{thread.detail}</p>
          {/if}
        </div>
      </li>
    {/each}
  </ol>
{/if}

<style>
  .empty {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .threads {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .thread {
    display: flex;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.375rem;
    height: 1.375rem;
    border: var(--border-hairline) dashed var(--ink-muted);
    border-radius: 0.6875rem 0.6875rem 0.6875rem 2px;
    color: var(--ink-muted);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
  }

  .badge[data-pinned='true'] {
    border-style: solid;
    border-color: var(--warn);
    background: var(--warn);
    color: var(--surface);
  }

  .words {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .text {
    font-size: var(--font-size-sm);
  }

  .meta {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    min-width: 0;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .on {
    flex: none;
    padding: 0 var(--space-1);
    border-radius: 4px;
    background: var(--faint);
    color: var(--ink);
    font-family: var(--font-mono);
  }

  .status {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .status[data-state='waiting'],
  .status[data-state='addressed'] {
    color: var(--ok);
  }

  .status[data-state='resolved'] {
    color: var(--ink-muted);
  }

  .detail {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }
</style>
