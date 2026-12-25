<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { invalidateAll } from '$app/navigation';
  import { ArtifactLiveEvents } from '#lib/artifacts/artifact-live-events.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
  import { QuestionLiveEvents } from '#lib/questions/answering/closing/question-live-events.ts';
  import { NeedsYouLiveEvents } from '#lib/needs-you/needs-you-live-events.ts';
  import { NotesLiveEvents } from '#lib/objectives/notes/notes-live-events.ts';
  import { MissionLiveEvents } from '#lib/objectives/mission/mission-live-events.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import ObjectiveArtifacts from '#lib/objectives-ui/ObjectiveArtifacts.svelte';
  import ObjectiveDescription from '#lib/objectives-ui/ObjectiveDescription.svelte';
  import ObjectiveMission from '#lib/objectives-ui/ObjectiveMission.svelte';
  import MissionStartSheet from '#lib/objectives-ui/mission-start/MissionStartSheet.svelte';
  import ObjectiveDetailHeader from '#lib/objectives-ui/ObjectiveDetailHeader.svelte';
  import ObjectiveNotes from '#lib/objectives-ui/ObjectiveNotes.svelte';
  import ObjectiveResearch from '#lib/objectives-ui/ObjectiveResearch.svelte';
  import ObjectiveProgressBar from '#lib/objectives-ui/ObjectiveProgressBar.svelte';
  import ObjectiveWork from '#lib/objectives-ui/ObjectiveWork.svelte';
  import { TasksLiveEvents } from '#lib/tasks/tasks-live-events.ts';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  const liveEvents = getLiveEventStream();

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [
        ObjectivesLiveEvents.SYNCED,
        MissionLiveEvents.UPDATED,
        NotesLiveEvents.changedIn(() =>
          data.notes.status === 'loaded' ? data.notes.scope : null,
        ),
        TasksLiveEvents.threadUpdatedFor(() =>
          data.detail.status === 'loaded' ? data.detail.objective.id : null,
        ),
        ArtifactLiveEvents.COMMENTS_CHANGED,
        NeedsYouLiveEvents.OPENED,
        NeedsYouLiveEvents.RESOLVED,
        QuestionLiveEvents.CLOSED,
      ],
      refresh: () => invalidateAll(),
    }).start(),
  );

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
</script>

<PageTitle title={`${detail?.title ?? 'Objective'} · Objectives`} />

<section class="objective" aria-labelledby="objective-title">
  {#if detail === null}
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
    <ObjectiveDetailHeader {detail} titleId="objective-title" />
    <ObjectiveProgressBar progress={detail.progress} />
    {#if detail.description !== null}
      <ObjectiveDescription source={detail.description} />
    {/if}
    <div class="columns">
      <ObjectiveWork {detail} />
      <div class="side">
        <div class="mission-slot" data-slot="mission">
          {#if data.missionStart !== null}
            {#key data.missionStart.objectiveId}
              <MissionStartSheet
                offer={data.missionStart}
                timeZone={data.viewer?.timeZone}
                message={form?.missionStart?.message ?? null}
              />
            {/key}
          {/if}
          {#if data.mission !== null || data.missionChat !== null}
            <ObjectiveMission
              report={data.mission}
              chat={data.missionChat}
              controlMessage={form?.missionControl?.message ?? null}
              {initiative}
              stopMessage={form?.missionStop?.message ?? null}
            />
          {/if}
        </div>
        <ObjectiveArtifacts
          artifacts={detail.artifacts}
          heading={detail.artifactsHeading}
        />
      </div>
    </div>
    <ObjectiveResearch
      research={data.research}
      refusal={form?.taskForm ?? null}
    />
    <ObjectiveNotes
      notes={data.notes}
      area={data.area}
      result={form?.note ?? null}
    />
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

  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
    gap: var(--space-5);
    align-items: start;
  }

  .side {
    display: grid;
    gap: var(--space-5);
    min-width: 0;
  }

  .mission-slot {
    display: grid;
    gap: var(--space-3);
  }

  .mission-slot:empty {
    display: none;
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

  @media (width < 40rem) {
    .columns {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
