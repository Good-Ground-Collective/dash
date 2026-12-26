<script lang="ts">
  import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';
  import type {
    StatusStage,
    StatusStageList,
    WorkItemStage,
  } from '#lib/api/status-stages/status-stage-contracts.ts';
  import { StageLabels } from '#lib/status-stages/stage-labels.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    list,
    id,
    busy,
    mounted,
    onchange,
    onreset,
  }: {
    list: StatusStageList;
    /** Unique on the page, and the stem of the ids inside the section. */
    id: string;
    busy: boolean;
    mounted: boolean;
    /** Whether the stage was saved. */
    onchange: (status: StatusStage, stage: WorkItemStage) => Promise<boolean>;
    onreset: (status: StatusStage) => void;
  } = $props();

  const management = getConnectionManagement();

  const source = $derived(
    list.provider === 'jira'
      ? `Jira site · ${list.account}`
      : `GitHub Project · ${list.account}`,
  );

  const stageOf = (status: StatusStage): WorkItemStage =>
    status.overrideStage ?? status.defaultStage;
</script>

<section class="tracker" aria-labelledby="{id}-title">
  <header>
    <h3 id="{id}-title">{list.title}</h3>
    <span class="detail">{source}</span>
  </header>
  <ul class="mapping-rows" aria-label="Statuses in {list.title}">
    {#each list.statuses as status, position (status.statusName)}
      {@const fieldId = `${id}-stage-${String(position)}`}
      <li data-status={status.statusName}>
        <div class="who">
          {#if management.allowed}
            <label class="name" for={fieldId}>{status.statusName}</label>
          {:else}
            <span class="name">{status.statusName}</span>
          {/if}
          <span class="detail">
            Default: {StageLabels.of(status.defaultStage)}
          </span>
        </div>
        <div class="controls">
          {#if management.allowed}
            <select
              id={fieldId}
              value={stageOf(status)}
              disabled={busy || !mounted}
              onchange={async (event) => {
                const select = event.currentTarget;
                const stage = workItemStageSchema.parse(select.value);
                if (!(await onchange(status, stage))) {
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
                  onreset(status);
                }}
              >
                Reset to default<span class="visually-hidden">
                  for {status.statusName}
                </span>
              </button>
            {/if}
          {:else}
            <span class="stage">{StageLabels.of(stageOf(status))}</span>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
</section>

<style>
  header {
    display: grid;
    gap: 2px;
  }
</style>
