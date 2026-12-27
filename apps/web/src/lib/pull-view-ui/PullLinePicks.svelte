<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { MissionControlError } from '#lib/api/mission-control-error.ts';
  import { HttpReviewPicks } from '#lib/api/review-picks/review-picks.ts';
  import type { ReviewPicksReadyEvent } from '#lib/api/review-picks/review-picks-contracts.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { PullLinePicks } from '#lib/pull-view/picks/pull-line-picks.ts';
  import { PullLinePicksWording } from '#lib/pull-view/picks/pull-line-picks-wording.ts';
  import { ReviewPicksEventReader } from '#lib/pull-view/picks/review-picks-event-reader.ts';
  import type { PullPicksState } from '#lib/pull-view/pull-view-types.ts';
  import type { PullView } from '#lib/pull-view/pull-view.ts';
  import PullPanel from '#lib/pull-view-ui/PullPanel.svelte';

  let {
    view,
    picks,
    timeZone,
  }: { view: PullView; picks: PullPicksState; timeZone: string } = $props();

  const client = HttpReviewPicks.inBrowser({ baseUrl: API_BASE_URL });
  const liveEvents = getLiveEventStream();

  /** What the browser re-read, shown in place of the page's copy. */
  let reread = $state.raw<PullPicksState | null>(null);
  let busy = $state(false);
  let refusal = $state<string | null>(null);
  let button = $state<HTMLButtonElement>();
  let pickedBefore: number | null = null;
  let latestRead = 0;

  let lines = $derived(
    new PullLinePicks({
      state: reread ?? picks,
      timeZone,
      repositoryUrl: view.repositoryUrl,
    }),
  );

  /** A quiet re-read keeps what's shown when Mission Control can't answer. Returns when the picks were made, `undefined` when the read failed. */
  const refresh = async (): Promise<number | null | undefined> => {
    const ticket = ++latestRead;
    try {
      const report = await client.read(view.id);
      if (ticket !== latestRead) return undefined;
      reread = { status: 'loaded', report };
      return report.picks?.pickedAt.getTime() ?? null;
    } catch {
      return undefined;
    }
  };

  const settle = async () => {
    busy = false;
    await tick();
    button?.focus();
  };

  const received = async (event: ReviewPicksReadyEvent) => {
    if (event.pullRequestNodeId !== view.id) return;
    const endsRun = busy;
    await refresh();
    if (endsRun) await settle();
  };

  const caughtUp = async () => {
    const pickedAt = await refresh();
    if (busy && pickedAt !== undefined && pickedAt !== pickedBefore) {
      await settle();
    }
  };

  /**
   * A page load can read the picks before a re-read does and still arrive after it, so it never
   * replaces a re-read: the picks are read again instead. That read can overtake a reconnect's
   * catch-up, so it ends a re-evaluation the same way.
   */
  const readAgainAfterPageLoad = (): void => {
    void picks;
    untrack(() => {
      if (reread !== null) void caughtUp();
    });
  };

  $effect(readAgainAfterPageLoad);

  const reEvaluate = async () => {
    if (busy) return;
    refusal = null;
    busy = true;
    pickedBefore = lines.pickedAtTime;

    try {
      await client.reEvaluate(view.id);
    } catch (error) {
      refusal = lines.refusal(
        error instanceof MissionControlError ? error : null,
      );
      await refresh();
      await settle();
    }
  };

  onMount(() =>
    liveEvents.subscribe({
      definition: ReviewPicksEventReader.READY,
      onEvent: (event) => void received(event),
      onOpen: ({ reconnected }) => {
        if (reconnected) void caughtUp();
      },
    }),
  );
</script>

<PullPanel
  id="pull-picks-title"
  panel="readTheseLines"
  title="Read these lines"
>
  <div class="body" aria-busy={busy}>
    <p class="caveat">{PullLinePicksWording.suggestionsOnly()}</p>

    {#if lines.notice !== null}
      <p class="empty">{lines.notice}</p>
    {/if}

    {#if lines.pickedAt !== null}
      <p class="meta">
        <span>{lines.pickedAt}</span>
        {#each lines.notes as note (note.text)}
          <span class:moved={note.warns}>{note.text}</span>
        {/each}
      </p>
    {/if}

    {#if lines.stoppedNote !== null}
      <p class="stopped">{lines.stoppedNote}</p>
    {/if}

    {#if lines.emptyLine !== null}
      <p class="empty">{lines.emptyLine}</p>
    {/if}

    {#if lines.hunks.length > 0}
      <ol class="hunks">
        {#each lines.hunks as hunk (hunk.key)}
          <li class="hunk">
            <div class="where">
              <code class="path">{hunk.path}</code>
              {#if hunk.range !== null}
                <span class="range">{hunk.range}</span>
              {/if}
            </div>
            <p class="reason">{hunk.reason}</p>
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <pre
              class="code"
              tabindex="0"
              aria-label={`Picked lines of ${hunk.path}`}>{#each hunk.lines as line, position (position)}<span
                  class={`line ${line.kind}`}>{line.sign}{line.text}</span
                >{/each}</pre>
            <div class="foot">
              {#if hunk.more !== null}
                <span class="more">{hunk.more}</span>
              {/if}
              {#if hunk.githubUrl !== null}
                <a
                  class="action"
                  href={hunk.githubUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View file on GitHub<span class="visually-hidden">
                    (opens GitHub)
                  </span>
                </a>
              {/if}
            </div>
          </li>
        {/each}
      </ol>
    {/if}

    {#if lines.offersReEvaluate}
      <div class="actions">
        <button
          type="button"
          class="action"
          bind:this={button}
          disabled={busy || !lines.canReEvaluate}
          onclick={reEvaluate}
        >
          {busy
            ? PullLinePicksWording.reEvaluating()
            : PullLinePicksWording.reEvaluate()}
        </button>
      </div>
    {/if}

    {#if refusal !== null}
      <p class="auth-error" role="alert">{refusal}</p>
    {/if}
  </div>
</PullPanel>

<style>
  .body {
    display: grid;
    gap: var(--space-3);
    min-width: 0;
    padding: var(--density-panel);
  }

  .caveat,
  .meta {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
  }

  .moved {
    color: var(--warn);
  }

  .stopped {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-sm);
  }

  .empty {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .hunks {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hunk {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .where {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    min-width: 0;
  }

  .path {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .range {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .reason {
    line-height: var(--line-height-body);
    overflow-wrap: anywhere;
  }

  .code {
    max-width: 100%;
    overflow-x: auto;
    margin: 0;
    padding: var(--space-3) 0;
    background: var(--faint);
    border-radius: var(--radius-control);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
  }

  .code:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .line {
    display: block;
    width: max-content;
    min-width: 100%;
    padding: 0 var(--space-3);
  }

  .line.added {
    background: var(--ok-surface);
    color: var(--ok);
  }

  .line.removed {
    background: var(--bad-surface);
    color: var(--bad);
  }

  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  .more {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .action {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
  }

  .action:hover:not(:disabled) {
    background: var(--faint);
  }

  .action:disabled {
    color: var(--ink-muted);
    cursor: not-allowed;
  }

  .action:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }
</style>
