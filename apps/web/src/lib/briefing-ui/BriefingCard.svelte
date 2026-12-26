<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { BriefingParagraph } from '#lib/api/briefings/briefing-contracts.ts';
  import { HttpBriefings } from '#lib/api/briefings/briefings.ts';
  import { MissionControlError } from '#lib/api/mission-control-error.ts';
  import { BriefingEventReader } from '#lib/briefing/briefing-event-reader.ts';
  import {
    BriefingRun,
    type BriefingRunEvent,
    type BriefingRunState,
  } from '#lib/briefing/briefing-run.ts';
  import {
    type BriefingState,
    BriefingView,
  } from '#lib/briefing/briefing-view.ts';
  import { BriefingWords } from '#lib/briefing/briefing-words.ts';
  import { BriefingWording } from '#lib/briefing/briefing-wording.ts';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';

  let { briefing, now }: { briefing: BriefingState; now: Date } = $props();

  const client = HttpBriefings.inBrowser({ baseUrl: API_BASE_URL });
  const liveEvents = getLiveEventStream();

  /** What the browser re-read, shown in place of the page's copy until the page loads again. */
  let reread = $state.raw<BriefingState | null>(null);
  let runState = $state.raw<BriefingRunState | null>(null);
  let starting = $state(false);
  let finished = $state('');
  let refusal = $state<string | null>(null);
  let button = $state<HTMLButtonElement>();
  let startedHere = false;
  let latestRead = 0;
  const ended = new Set<string>();

  let view = $derived(new BriefingView({ state: reread ?? briefing, now }));
  let run = $derived(
    runState ?? BriefingRun.reconcile(view.running, { ended }),
  );
  let busy = $derived(starting || BriefingRun.busy(run));
  let statusLine = $derived(
    run.phase === 'running'
      ? BriefingWording.stage(run.stage)
      : run.phase === 'requested' || starting
        ? BriefingWording.requested()
        : finished,
  );

  $effect(() => {
    void briefing;
    reread = null;
    runState = null;
    finished = '';
  });

  /** Drops the briefing shown for the notice, when that is why Mission Control refused. */
  const showNoWorkspaceIfRefused = (
    error: MissionControlError | null,
  ): boolean => {
    if (!BriefingView.refusesForNoWorkspace(error)) return false;

    latestRead += 1;
    reread = { status: 'no-active-workspace' };
    runState = BriefingRun.idle();
    finished = '';
    startedHere = false;
    return true;
  };

  /** A quiet re-read keeps what's shown when Mission Control can't answer. */
  const refresh = async () => {
    const ticket = ++latestRead;
    try {
      const briefings = await client.latest();
      if (ticket !== latestRead) return;
      reread = { status: 'loaded', briefings };
      runState = BriefingRun.reconcile(briefings.running, {
        current: run,
        ended,
      });
    } catch (error) {
      if (ticket === latestRead) {
        showNoWorkspaceIfRefused(
          error instanceof MissionControlError ? error : null,
        );
      }
    }
  };

  const receive = async (event: BriefingRunEvent) => {
    if (event.kind === 'ready') ended.add(event.runId);

    const step = BriefingRun.receive({ state: run, event });
    runState = step.state;
    if (step.finished !== null) {
      finished = BriefingWording.finished(step.finished);
    }
    if (step.refetch) await refresh();
    if (step.finished === null) {
      runState = BriefingRun.confirm({ state: run, event });
      return;
    }

    if (startedHere) {
      startedHere = false;
      await tick();
      button?.focus();
    }
  };

  const regenerate = async () => {
    if (busy) return;
    refusal = null;
    finished = '';
    starting = true;
    startedHere = true;

    try {
      const accepted = await client.regenerate();
      if (run.phase === 'idle' && !ended.has(accepted.runId)) {
        runState = BriefingRun.requested(accepted.runId);
      }
    } catch (error) {
      startedHere = false;
      const refused = error instanceof MissionControlError ? error : null;
      if (!showNoWorkspaceIfRefused(refused)) {
        refusal = BriefingWording.refusal(refused);
        await refresh();
      }
    } finally {
      starting = false;
    }
  };

  const refreshWhenVisible = () => {
    if (document.visibilityState === 'visible') {
      void refresh();
    }
  };

  onMount(() => {
    const stopProgress = liveEvents.subscribe({
      definition: BriefingEventReader.PROGRESS,
      onEvent: (event) => void receive(event),
      onOpen: ({ reconnected }) => {
        if (reconnected) void refresh();
      },
    });
    const stopReady = liveEvents.subscribe({
      definition: BriefingEventReader.READY,
      onEvent: (event) => void receive(event),
    });
    return () => {
      stopProgress();
      stopReady();
    };
  });
</script>

<svelte:document onvisibilitychange={refreshWhenVisible} />

{#snippet words(paragraph: BriefingParagraph)}
  {#each BriefingWords.of(paragraph) as word, position (position)}
    {#if word.spaceBefore}{' '}{/if}
    {#if word.href !== null}
      <a href={word.href}>{word.text}</a>
    {:else}
      {word.text}
    {/if}
  {/each}
{/snippet}

<HomeSection id="briefing-title" title="Briefing">
  {#snippet aside()}
    {#if view.generated !== null}
      <span class="meta">{view.generated}</span>
    {/if}
  {/snippet}

  <div class="body">
    <div class="content" aria-busy={busy}>
      {#if view.message !== null}
        <p class="message">{view.message}</p>
      {/if}
      {#if view.note !== null}
        <p class="note">{view.note}</p>
      {/if}
      {#if view.sections !== null}
        <p class="paragraph opening">{@render words(view.sections.opening)}</p>
        {#if view.sections.actions.length > 0}
          <ul class="actions" aria-label="Actions">
            {#each view.sections.actions as action, index (index)}
              <li>{@render words(action)}</li>
            {/each}
          </ul>
        {/if}
        {#if view.sections.closing.length > 0}
          <p class="paragraph closing">
            {@render words(view.sections.closing)}
          </p>
        {/if}
      {:else}
        {#each view.paragraphs as paragraph, index (index)}
          <p class="paragraph">{@render words(paragraph)}</p>
        {/each}
      {/if}
    </div>

    <p class="status" role="status">{statusLine}</p>
    {#if refusal !== null}
      <p class="auth-error" role="alert">{refusal}</p>
    {/if}

    {#if view.status === 'empty' || view.status === 'ready'}
      <footer>
        {#if view.sources.length > 0}
          <p class="sources">Sources: {view.sources.join(' · ')}</p>
        {/if}
        {#if view.budgetNote !== null}
          <p class="sources">{view.budgetNote}</p>
        {/if}
        <button
          class="auth-button quiet"
          type="button"
          bind:this={button}
          disabled={busy || !view.canRegenerate}
          onclick={regenerate}
        >
          {busy ? 'Regenerating…' : 'Regenerate'}
        </button>
      </footer>
    {/if}
  </div>
</HomeSection>

<style>
  .body {
    display: grid;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .content {
    display: grid;
    gap: var(--space-3);
  }

  .content:empty {
    display: none;
  }

  .message,
  .status,
  .sources {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .status:empty {
    display: none;
  }

  .paragraph,
  .actions li {
    line-height: var(--line-height-body);
    overflow-wrap: anywhere;
  }

  .actions {
    display: grid;
    gap: var(--space-2);
    padding-left: var(--space-5);
    list-style: disc;
  }

  .note {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
    color: var(--warn);
    font-size: var(--font-size-sm);
  }

  a {
    color: inherit;
    text-decoration: underline dotted 1px var(--ink-muted);
    text-underline-offset: 0.2em;
  }

  a:hover {
    text-decoration-style: solid;
    text-decoration-color: currentcolor;
  }

  a:focus-visible {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  footer .sources {
    flex: 1 1 14rem;
  }

  .meta {
    min-width: 0;
  }
</style>
