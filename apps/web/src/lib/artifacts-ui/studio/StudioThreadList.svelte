<script lang="ts">
  import type { StudioThread } from '#lib/artifacts/studio/studio-threads.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';

  /** The comments on the artifact, oldest first: who or what each is about, the version it was made on, and what the agent has done about it. A pinned comment shows the text of the element it is pinned to, and selecting it scrolls the frame to its pin. The thread a pin was clicked on scrolls into view and is marked. “See vN” shows the version that addressed a comment, and Resolve closes it. The text of every comment and element is shown as plain text. */
  let {
    threads,
    unreadable,
    focusedNumber,
    focusTick,
    onselect,
    onsee,
    onresolve,
    resolving,
    resolveFailed,
  }: {
    threads: StudioThread[];
    /** Whether Mission Control could not send the comments, so an empty list is not to be believed. */
    unreadable: boolean;
    /** The number of the thread a pin was clicked on, `null` before any. */
    focusedNumber: number | null;
    /** Changes each time a pin is clicked, so clicking the same pin again scrolls again. */
    focusTick: number;
    onselect: (thread: StudioThread) => void;
    onsee: (version: number) => void;
    onresolve: (thread: StudioThread) => void;
    /** The ids of the comments whose Resolve is waiting on Mission Control. */
    resolving: ReadonlySet<string>;
    /** The ids of the comments whose last Resolve did not go through. */
    resolveFailed: ReadonlySet<string>;
  } = $props();

  let list = $state<HTMLOListElement | null>(null);

  $effect(() => {
    void focusTick;
    if (focusedNumber === null) return;
    list
      ?.querySelector(`[data-thread-number="${focusedNumber}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  });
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
  <ol class="threads" data-part="studio-threads" bind:this={list}>
    {#each threads as thread (thread.id)}
      <li
        class="thread"
        data-state={thread.state}
        data-thread-number={thread.number}
        data-focused={thread.number === focusedNumber}
      >
        <button type="button" class="select" onclick={() => onselect(thread)}>
          <span class="badge" data-pinned={thread.pinned} aria-hidden="true">
            {thread.number}
          </span>
          <span class="words">
            <span class="text">{thread.text}</span>
            <span class="meta" data-part="thread-meta">
              {StudioWording.threadMeta(thread)}
            </span>
            <span class="status" data-state={thread.state}>
              {thread.status}
            </span>
            {#if thread.detail !== null}
              <span class="detail">{thread.detail}</span>
            {/if}
          </span>
        </button>
        {#if thread.seeVersion !== null || thread.state !== 'resolved'}
          <div class="actions">
            {#if thread.seeVersion !== null}
              {@const see = thread.seeVersion}
              <button type="button" class="action" onclick={() => onsee(see)}>
                {StudioWording.see(see)}
              </button>
            {/if}
            {#if thread.state !== 'resolved'}
              <button
                type="button"
                class="action"
                aria-label={StudioWording.resolveLabel(thread.number)}
                disabled={resolving.has(thread.id)}
                onclick={() => onresolve(thread)}
              >
                {StudioWording.RESOLVE}
              </button>
            {/if}
          </div>
        {/if}
        {#if resolveFailed.has(thread.id)}
          <p class="failed" role="alert" data-part="thread-resolve-failed">
            {StudioWording.RESOLVE_FAILED}
          </p>
        {/if}
      </li>
    {/each}
  </ol>
{/if}

<style>
  .empty {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .failed {
    margin: 0;
    color: var(--bad);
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
    flex-direction: column;
    gap: var(--space-1);
    padding-top: var(--space-3);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .thread[data-focused='true'] {
    background: var(--faint);
  }

  .select {
    display: flex;
    width: 100%;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .select:focus-visible,
  .action:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding-left: calc(1.375rem + var(--space-3));
  }

  .action {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .action:hover {
    background: var(--faint);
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
    display: block;
    font-size: var(--font-size-sm);
  }

  .meta {
    display: block;
    min-width: 0;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .status {
    display: block;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .status[data-state='detached'] {
    color: var(--ink);
  }

  .status[data-state='waiting'],
  .status[data-state='addressed'] {
    color: var(--ok);
  }

  .status[data-state='resolved'] {
    color: var(--ink-muted);
  }

  .detail {
    display: block;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }
</style>
