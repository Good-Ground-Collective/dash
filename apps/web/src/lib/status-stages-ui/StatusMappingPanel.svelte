<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { FieldMapping } from '#lib/api/field-mapping/field-mapping-contracts.ts';
  import { HttpFieldMapping } from '#lib/api/field-mapping/field-mapping.ts';
  import type {
    StatusStage,
    StatusStageList,
    WorkItemStage,
  } from '#lib/api/status-stages/status-stage-contracts.ts';
  import { HttpStatusStages } from '#lib/api/status-stages/status-stages.ts';
  import {
    FieldMappingFlow,
    type FieldMappingOutcome,
  } from '#lib/field-mapping/field-mapping-flow.ts';
  import { TrackerConnections } from '#lib/field-mapping/tracker-connections.ts';
  import { FieldMappingWording } from '#lib/field-mapping/field-mapping-wording.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import { StageLabels } from '#lib/status-stages/stage-labels.ts';
  import {
    StatusStageFlow,
    type StatusStageOutcome,
  } from '#lib/status-stages/status-stage-flow.ts';
  import '#lib/status-stages-ui/mapping-rows.css';
  import PriorityDueDateSection from '#lib/field-mapping-ui/PriorityDueDateSection.svelte';
  import StatusListSection from '#lib/status-stages-ui/StatusListSection.svelte';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  const flow = new StatusStageFlow({
    stages: HttpStatusStages.inBrowser({ baseUrl: API_BASE_URL }),
  });
  const mappingFlow = new FieldMappingFlow({
    client: HttpFieldMapping.inBrowser({ baseUrl: API_BASE_URL }),
  });
  const liveEvents = getLiveEventStream();
  const management = getConnectionManagement();

  let lists = $state<StatusStageList[] | null>(null);
  let busy = $state(false);
  let mounted = $state(false);
  let problem = $state<string | null>(null);
  let saved = $state<string | null>(null);
  let mappings = $state<FieldMapping[] | null>(null);

  const connections = $derived(
    TrackerConnections.of({ lists: lists ?? [], mappings: mappings ?? [] }),
  );

  const show = (outcome: StatusStageOutcome) => {
    if (outcome.kind === 'lists') {
      lists = outcome.lists;
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
    } else {
      problem =
        'Your session ended. Sign in again to change your status mapping.';
    }
  };

  const run = async (
    work: () => Promise<StatusStageOutcome>,
    done: string,
  ): Promise<StatusStageOutcome | null> => {
    if (busy) return null;
    busy = true;
    problem = null;
    saved = null;
    const outcome = await work();
    show(outcome);
    if (outcome.kind === 'lists') saved = done;
    busy = false;
    return outcome;
  };

  const target = (list: StatusStageList, status: StatusStage) => ({
    connectionId: list.connectionId,
    scopeNodeId: list.scopeNodeId,
    statusName: status.statusName,
  });

  const changeStage = async (
    list: StatusStageList,
    status: StatusStage,
    stage: WorkItemStage,
  ) => {
    const outcome = await run(
      async () => flow.change({ ...target(list, status), stage }),
      `${status.statusName} is now ${StageLabels.of(stage)}.`,
    );
    return outcome === null || outcome.kind === 'lists';
  };

  const resetStage = (list: StatusStageList, status: StatusStage) => {
    void run(
      async () => flow.reset(target(list, status)),
      `${status.statusName} is back to ${StageLabels.of(status.defaultStage)}.`,
    );
  };

  const saveMapping = async (
    work: () => Promise<FieldMappingOutcome>,
    scope: string,
  ): Promise<string | null> => {
    if (busy) return null;
    busy = true;
    problem = null;
    saved = null;
    const outcome = await work();
    busy = false;
    if (outcome.kind === 'problem') return outcome.message;
    mappings = outcome.mappings;
    saved = FieldMappingWording.saved(scope);
    return null;
  };

  const loadMappings = async () => {
    const outcome = await mappingFlow.load();
    if (outcome.kind === 'mappings') mappings = outcome.mappings;
    return outcome;
  };

  onMount(() => {
    mounted = true;
    void flow.load().then(show);
    void loadMappings().then((outcome) => {
      if (outcome.kind === 'problem') problem = outcome.message;
    });
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.SYNCED],
      refresh: async () => {
        const [outcome] = await Promise.all([flow.load(), loadMappings()]);
        if (outcome.kind === 'lists') lists = outcome.lists;
      },
    }).start(),
  );
</script>

<section class="panel status-mapping" aria-labelledby="status-mapping-title">
  <header>
    <h2 id="status-mapping-title">Status mapping</h2>
    {#if management.allowed}
      <p class="muted">
        Each tracker names its statuses its own way. Pick the stage Dash puts
        each one in on Objectives; until you do, Dash uses its default.
      </p>
    {/if}
  </header>

  {#if lists === null && mappings === null}
    <p class="muted" role="status">Checking for statuses…</p>
  {:else if lists !== null && mappings !== null && connections.length === 0}
    <p class="muted">
      No statuses yet. They appear here once Dash has read a Jira site or a
      GitHub Project.
    </p>
  {:else}
    {#each connections as connection (connection.connectionId)}
      {#each connection.lists as list (list.scopeNodeId)}
        <StatusListSection
          {list}
          id="status-list-{connection.connectionId}-{list.scopeNodeId}"
          {busy}
          {mounted}
          onchange={async (status, stage) => changeStage(list, status, stage)}
          onreset={(status) => {
            resetStage(list, status);
          }}
        />
      {/each}
      {#each connection.mappings as mapping (mapping.scopeNodeId)}
        <PriorityDueDateSection
          {mapping}
          id="field-mapping-{connection.connectionId}-{mapping.scopeNodeId}"
          flow={mappingFlow}
          {busy}
          save={saveMapping}
        />
      {/each}
    {/each}
  {/if}

  <div role="alert" class="region">
    {#if problem !== null}
      <p class="auth-error">{problem}</p>
    {/if}
  </div>
  <div role="status" class="region">
    {#if saved !== null}
      <p class="saved">{saved}</p>
    {/if}
  </div>
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .saved {
    font-size: var(--font-size-sm);
  }

  .region:empty {
    display: none;
  }
</style>
