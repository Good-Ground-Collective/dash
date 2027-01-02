<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { invalidate } from '$app/navigation';
  import { page } from '$app/state';
  import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
  import { ArtifactLiveEvents } from '#lib/artifacts/artifact-live-events.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
  import { QuestionLiveEvents } from '#lib/questions/answering/closing/question-live-events.ts';
  import { NeedsYouLiveEvents } from '#lib/needs-you/needs-you-live-events.ts';
  import { NotesLiveEvents } from '#lib/objectives/notes/notes-live-events.ts';
  import { MissionLiveEvents } from '#lib/objectives/mission/mission-live-events.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import { ObjectivePageDependencies } from '#lib/objectives/detail/objective-page-dependencies.ts';
  import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';
  import ObjectiveArtifacts from '#lib/objectives-ui/ObjectiveArtifacts.svelte';
  import ObjectiveDescription from '#lib/objectives-ui/ObjectiveDescription.svelte';
  import MissionTab from '#lib/objectives-ui/mission-tab/MissionTab.svelte';
  import MissionHeaderControls from '#lib/objectives-ui/mission-chat/MissionHeaderControls.svelte';
  import ObjectiveDetailHeader from '#lib/objectives-ui/ObjectiveDetailHeader.svelte';
  import ObjectiveNotes from '#lib/objectives-ui/ObjectiveNotes.svelte';
  import ObjectiveOverview from '#lib/objectives-ui/overview/ObjectiveOverview.svelte';
  import ObjectiveSyncControl from '#lib/objectives-ui/ObjectiveSyncControl.svelte';
  import ObjectiveResearch from '#lib/objectives-ui/ObjectiveResearch.svelte';
  import ObjectiveTabStrip from '#lib/objectives-ui/ObjectiveTabStrip.svelte';
  import ObjectiveWork from '#lib/objectives-ui/ObjectiveWork.svelte';
  import { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
  import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';
  import { TasksLiveEvents } from '#lib/tasks/tasks-live-events.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  /** Every accepted artifact version in the workspace, not only those of the artifacts shown here. The objective lists an artifact only once a version of it is accepted, so a new artifact’s first version names one the page has never heard of. */
  const anyArtifactVersion = ArtifactLiveEvents.VERSION_ACCEPTED;

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [
        ObjectivesLiveEvents.SYNCED,
        ObjectivesLiveEvents.SYNC_FINISHED,
        ObjectivesLiveEvents.OVERLAY_CHANGED,
        MissionLiveEvents.UPDATED,
        NotesLiveEvents.changedIn(() =>
          data.notes.status === 'loaded' ? data.notes.scope : null,
        ),
        TasksLiveEvents.threadUpdatedFor(() =>
          data.detail.status === 'loaded' ? data.detail.objective.id : null,
        ),
        TasksLiveEvents.updatedFor(() => data.missionChat?.taskId ?? null),
        TaskChatLiveEvents.sessionOptionsUpdatedFor(
          () => data.missionChat?.taskId ?? null,
        ),
        ArtifactLiveEvents.COMMENTS_CHANGED,
        anyArtifactVersion,
        NeedsYouLiveEvents.OPENED,
        NeedsYouLiveEvents.RESOLVED,
        QuestionLiveEvents.CLOSED,
      ],
      refresh: () => invalidate(ObjectivePageDependencies.DETAIL),
    }).start(),
  );

  const browserChat = HttpTaskChat.inBrowser({ baseUrl: API_BASE_URL });
  const missionTaskId = $derived(data.missionChat?.taskId ?? null);
  const missionLines = $derived(
    data.missionTranscript?.status === 'loaded' &&
      data.missionTranscript.taskId === missionTaskId
      ? data.missionTranscript.entries
      : null,
  );
  const missionLinesRead = $derived(missionLines !== null);

  /** Held by the page, so the chat keeps following while another tab shows. */
  const missionChat = $derived.by(() => {
    if (missionTaskId === null || !missionLinesRead) return null;
    return new TaskChatSvelte({
      taskId: missionTaskId,
      initial: untrack(() => missionLines) ?? [],
      reads: browserChat,
      writes: browserChat,
      task: () =>
        data.missionChatTask?.status === 'loaded'
          ? data.missionChatTask.task
          : null,
    });
  });

  $effect(() => {
    const held = missionChat;
    if (held === null) return;
    const stop = untrack(() => held.follow(liveEvents));
    return () => {
      stop();
      held.release();
    };
  });

  let askedTaskId: string | null = null;

  /** A new mission chat has no lines read yet, so read them once. */
  function readTranscriptOfNewChat(): void {
    if (missionTaskId === null || missionLinesRead) return;
    if (askedTaskId === missionTaskId) return;
    askedTaskId = missionTaskId;
    void invalidate(ObjectivePageDependencies.MISSION_TRANSCRIPT);
  }
  $effect(readTranscriptOfNewChat);

  let detail = $derived(
    data.detail.status === 'loaded'
      ? new ObjectiveDetail({
          objective: data.detail.objective,
          activity: data.activity,
          profile: data.profile,
        })
      : null,
  );

  let initiative = $derived(
    data.detail.status === 'loaded' && 'epics' in data.detail.objective
      ? data.detail.objective
      : null,
  );

  let tab = $derived(ObjectiveTabs.of(page.url));
  let tabs = $derived(
    ObjectiveTabs.links({
      url: page.url,
      counts: {
        overview:
          (detail?.waiting.length ?? 0) + (data.attention?.items.length ?? 0) ||
          undefined,
        work: detail?.ticketCount,
        artifacts: detail?.artifacts.length,
        notes:
          data.notes.status === 'loaded' ? data.notes.notes.length : undefined,
      },
    }),
  );
</script>

<PageTitle title={`${detail?.title ?? 'Objective'} · Objectives`} />

<section class="objective" aria-labelledby="objective-title">
  {#if detail === null || data.detail.status !== 'loaded'}
    <a class="back" href="/objectives">← Objectives</a>
    <div class="notice" role="status">
      <h1 id="objective-title" class="notice-title">
        This objective didn’t load
      </h1>
      <p class="notice-body">
        Mission Control didn’t send your objectives. Reload to try again; the
        rest of Dash still works.
      </p>
    </div>
  {:else}
    <ObjectiveDetailHeader {detail} titleId="objective-title">
      {#snippet actions()}
        {#if data.detail.status === 'loaded' && data.detail.connection !== null}
          {#key data.detail.connection.id}
            <ObjectiveSyncControl
              objectiveId={data.detail.objective.id}
              connection={data.detail.connection}
              answer={form?.objectiveSync ?? null}
            />
          {/key}
        {/if}
        <MissionHeaderControls
          offer={data.missionStart}
          chat={data.missionChat}
          timeZone={data.viewer?.timeZone}
          workspaceId={data.workspaces?.activeWorkspaceId ?? null}
          sheetMessage={form?.missionStart?.message ??
            form?.missionPreparation?.message ??
            null}
          controlMessage={form?.missionControl?.message ?? null}
        />
      {/snippet}
    </ObjectiveDetailHeader>
    <ObjectiveTabStrip {tabs} />
    {#if tab === 'overview'}
      <ObjectiveOverview
        {detail}
        objective={data.detail.objective}
        mission={data.mission}
        attention={data.attention}
        truncated={data.detail.truncated}
      />
      {#if detail.description !== null}
        <ObjectiveDescription source={detail.description} />
      {/if}
    {:else if tab === 'mission'}
      {#if data.mission !== null || data.missionChat !== null}
        <MissionTab
          report={data.mission}
          chat={data.missionChat}
          task={data.missionChatTask}
          benches={data.research.benches}
          liveChat={missionChat}
          transcriptFailed={data.missionTranscript?.status === 'failed'}
          viewerId={data.viewer?.id ?? null}
          progress={detail.progress}
          initiative={data.mission?.coveredBy
            ? data.coveringInitiative
            : initiative}
          epic={data.mission?.coveredBy && data.detail.status === 'loaded'
            ? data.detail.objective
            : null}
          stopMessage={form?.missionStop?.message ?? null}
        />
      {/if}
    {:else if tab === 'work'}
      <ObjectiveWork {detail} />
      <ObjectiveResearch
        research={data.research}
        refusal={form?.taskForm ?? null}
      />
    {:else if tab === 'artifacts'}
      <ObjectiveArtifacts
        artifacts={detail.artifacts}
        heading={detail.artifactsHeading}
      />
    {:else}
      <ObjectiveNotes
        notes={data.notes}
        area={data.area}
        result={form?.note ?? null}
      />
    {/if}
  {/if}
</section>

<style>
  .objective {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .back {
    display: inline-flex;
    align-items: center;
    width: fit-content;
    min-height: var(--touch-target);
    color: var(--ink-muted);
  }

  .notice {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-4);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .notice-title {
    font-size: inherit;
    font-weight: var(--font-weight-medium);
    color: var(--warn);
  }

  .notice-body {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
