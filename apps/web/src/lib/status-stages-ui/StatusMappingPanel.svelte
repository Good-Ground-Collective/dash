<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';
  import type {
    StatusStage,
    StatusStageList,
    WorkItemStage,
  } from '#lib/api/status-stages/status-stage-contracts.ts';
  import { HttpStatusStages } from '#lib/api/status-stages/status-stages.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import { StageLabels } from '#lib/status-stages/stage-labels.ts';
  import {
    StatusStageFlow,
    type StatusStageOutcome,
  } from '#lib/status-stages/status-stage-flow.ts';

  const flow = new StatusStageFlow({
    stages: HttpStatusStages.inBrowser({ baseUrl: API_BASE_URL }),
  });
  const liveEvents = getLiveEventStream();

  let lists = $state<StatusStageList[] | null>(null);
  let busy = $state(false);
  let mounted = $state(false);
  let problem = $state<string | null>(null);
  let saved = $state<string | null>(null);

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

  const source = (list: StatusStageList) =>
    list.provider === 'jira'
      ? `Jira site · ${list.account}`
      : `GitHub Project · ${list.account}`;

  const stageOf = (status: StatusStage): WorkItemStage =>
    status.overrideStage ?? status.defaultStage;

  onMount(() => {
    mounted = true;
    void flow.load().then(show);
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.SYNCED],
      refresh: async () => {
        const outcome = await flow.load();
        if (outcome.kind === 'lists') lists = outcome.lists;
      },
    }).start(),
  );
</script>

<section class="panel" aria-labelledby="status-mapping-title">
  <header>
    <h2 id="status-mapping-title">Status mapping</h2>
    <p class="muted">
      Each tracker names its statuses its own way. Pick the stage Dash puts each
      one in on Objectives; until you do, Dash uses its default.
    </p>
  </header>

  {#if lists === null}
    <p class="muted" role="status">Checking for statuses…</p>
  {:else if lists.length === 0}
    <p class="muted">
      No statuses yet. They appear here once Dash has read a Jira site or a
      GitHub Project.
    </p>
  {:else}
    {#each lists as list, index (`${list.connectionId}:${list.scopeNodeId}`)}
      <section class="tracker" aria-labelledby="status-list-{index}">
        <header>
          <h3 id="status-list-{index}">{list.title}</h3>
          <span class="detail">{source(list)}</span>
        </header>
        <ul class="statuses" aria-label="Statuses in {list.title}">
          {#each list.statuses as status, position (status.statusName)}
            {@const fieldId = `stage-${String(index)}-${String(position)}`}
            <li data-status={status.statusName}>
              <div class="who">
                <label class="name" for={fieldId}>{status.statusName}</label>
                <span class="detail">
                  Default: {StageLabels.of(status.defaultStage)}
                </span>
              </div>
              <div class="controls">
                <select
                  id={fieldId}
                  value={stageOf(status)}
                  disabled={busy || !mounted}
                  onchange={async (event) => {
                    const select = event.currentTarget;
                    const stage = workItemStageSchema.parse(select.value);
                    const outcome = await run(
                      async () =>
                        flow.change({ ...target(list, status), stage }),
                      `${status.statusName} is now ${StageLabels.of(stage)}.`,
                    );
                    if (outcome !== null && outcome.kind !== 'lists') {
                      select.value = stageOf(status);
                    }
                  }}
                >
                  {#each StageLabels.ORDER as stage (stage)}
                    <option value={stage}>{StageLabels.of(stage)}</option>
                  {/each}
                </select>
                {#if status.overrideStage !== null}
                  <button
                    class="auth-button quiet"
                    type="button"
                    disabled={busy}
                    onclick={() => {
                      void run(
                        async () => flow.reset(target(list, status)),
                        `${status.statusName} is back to ${StageLabels.of(status.defaultStage)}.`,
                      );
                    }}
                  >
                    Reset to default<span class="visually-hidden">
                      for {status.statusName}
                    </span>
                  </button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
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

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .muted,
  .detail {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .detail,
  .saved {
    font-size: var(--font-size-sm);
  }

  .tracker {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }

  .tracker header {
    display: grid;
    gap: 2px;
  }

  .statuses {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .who {
    display: grid;
    flex: 1 1 10rem;
    gap: 2px;
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .controls {
    display: flex;
    flex: 1 1 12rem;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }

  select {
    flex: 1 1 8rem;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
  }

  .region:empty {
    display: none;
  }
</style>
