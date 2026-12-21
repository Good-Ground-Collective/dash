<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import ResearchBox from '#lib/tasks-ui/ResearchBox.svelte';
  import ThreadList from '#lib/tasks-ui/ThreadList.svelte';
  import { TasksLiveEvents } from '#lib/tasks/tasks-live-events.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [TasksLiveEvents.UPDATED, TasksLiveEvents.THREAD_UPDATED],
      refresh: () => invalidateAll(),
    }).start(),
  );
</script>

<PageTitle title="Tasks" />

<section class="tasks" aria-labelledby="tasks-title">
  <header class="intro">
    <h1 id="tasks-title">Tasks</h1>
    <p class="muted">
      Ask a research question and follow it here. A bench works on it, and the
      answer is a document you can open.
    </p>
  </header>

  <ResearchBox benches={data.benches} refusal={form?.taskForm ?? null} />

  <HomeSection id="threads-title" title="Threads">
    {#snippet aside()}
      <nav class="filter" aria-label="Thread status">
        <a
          href="/tasks"
          aria-current={data.showing === 'open' ? 'page' : undefined}
        >
          Open
        </a>
        <a
          href="/tasks?status=answered"
          aria-current={data.showing === 'answered' ? 'page' : undefined}
        >
          Answered
        </a>
      </nav>
    {/snippet}
    {#if data.threads.status === 'failed'}
      <div class="notice" role="status">
        <p class="title">Threads didn’t load</p>
        <p class="body">
          Mission Control didn’t send them. Reload to try again; the rest of
          Dash still works.
        </p>
      </div>
    {:else}
      <ThreadList
        threads={data.threads.threads}
        benches={data.benches}
        showing={data.showing}
      />
    {/if}
  </HomeSection>
</section>

<style>
  .tasks {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .intro {
    display: grid;
    gap: var(--space-1);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .muted {
    color: var(--ink-muted);
  }

  .filter {
    display: flex;
    gap: var(--space-2);
  }

  .filter a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    color: var(--ink-muted);
    text-decoration: none;
  }

  .filter a[aria-current='page'] {
    background: var(--faint);
    color: var(--ink);
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    background: var(--warn-surface);
  }

  .title {
    font-weight: var(--font-weight-medium);
    color: var(--warn);
  }

  .body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
