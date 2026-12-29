<script lang="ts">
  import { onMount } from 'svelte';
  import '#lib/auth-ui/auth-form.css';
  import { MissionControlError } from '#lib/api/mission-control-error.ts';
  import type { WorkspaceSettingsView } from '#lib/api/workspaces/workspace-settings-contracts.ts';
  import type { WorkspaceSettingsClient } from '#lib/api/workspaces/workspace-settings.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import {
    type WorkspaceSettingsFields,
    WorkspaceSettingsForm,
  } from '#lib/workspaces/settings/workspace-settings-form.ts';
  import { WorkspaceSettingsLiveEvents } from '#lib/workspaces/settings/workspace-settings-live-events.ts';
  import BriefingHoursPicker from './BriefingHoursPicker.svelte';

  let {
    client,
    canEdit,
  }: { client: WorkspaceSettingsClient; canEdit: boolean } = $props();

  const budgets = [
    ['briefingMonthlyBudgetUsd', 'Briefing monthly budget (USD)'],
    ['summaryMonthlyBudgetUsd', 'Session summary monthly budget (USD)'],
    ['mentionMonthlyBudgetUsd', 'Mention monthly budget (USD)'],
    ['reviewPickMonthlyBudgetUsd', 'Review pick monthly budget (USD)'],
  ] as const;
  const timeZones = Intl.supportedValuesOf('timeZone');
  const stream = getLiveEventStream();

  let view = $state<WorkspaceSettingsView | null>(null);
  let fields = $state<WorkspaceSettingsFields | null>(null);
  let unavailable = $state(false);
  let problem = $state<string | null>(null);
  let saved = $state(false);
  let busy = $state(false);
  const models = $derived(
    view === null || fields === null
      ? []
      : WorkspaceSettingsForm.briefingModels({
          allowed: view.allowedBriefingModels,
          standard: view.defaults.briefingModel,
          chosen: fields.briefingModel,
        }),
  );

  const refresh = async (): Promise<void> => {
    const latest = await client.read();
    const next = WorkspaceSettingsForm.fields(latest.overrides);
    fields =
      view === null || fields === null
        ? next
        : WorkspaceSettingsForm.rebased({
            typed: fields,
            saved: WorkspaceSettingsForm.fields(view.overrides),
            latest: next,
          });
    view = latest;
    unavailable = false;
  };

  const edit = (change: Partial<WorkspaceSettingsFields>): void => {
    if (fields === null) return;
    fields = { ...fields, ...change };
    saved = false;
  };

  const save = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    if (busy || !canEdit || fields === null) return;
    saved = false;
    problem = null;

    const entry = WorkspaceSettingsForm.entry(fields);
    if (!entry.valid) {
      problem = entry.problem;
      return;
    }

    busy = true;
    try {
      view = await client.save(entry.overrides);
      fields = WorkspaceSettingsForm.fields(view.overrides);
      saved = true;
    } catch (error) {
      problem =
        (error instanceof MissionControlError
          ? error.serverMessage
          : undefined) ?? 'Couldn’t save';
    } finally {
      busy = false;
    }
  };

  onMount(() => {
    void refresh().catch(() => (unavailable = true));
    return new LiveFeedRefresh({
      stream,
      definitions: [WorkspaceSettingsLiveEvents.CHANGED],
      refresh,
    }).start();
  });
</script>

{#if unavailable}
  <p class="auth-error" role="alert">Budgets are unavailable</p>
{:else if view === null || fields === null}
  <p class="panel muted">Loading…</p>
{:else}
  <form class="panel" data-part="workspace-budgets" novalidate onsubmit={save}>
    {#each budgets as [name, label] (name)}
      <div class="auth-field">
        <label for={name}>{label}</label>
        <input
          id={name}
          data-part="workspace-budget"
          inputmode="decimal"
          autocomplete="off"
          disabled={!canEdit || busy}
          placeholder={String(view.defaults[name])}
          value={fields[name]}
          oninput={(event) => edit({ [name]: event.currentTarget.value })}
        />
      </div>
    {/each}

    <div class="auth-field">
      <label for="briefingModel">Briefing model</label>
      <select
        id="briefingModel"
        data-part="workspace-briefing-model"
        data-default={fields.briefingModel === '' ? '' : undefined}
        disabled={!canEdit || busy}
        value={fields.briefingModel}
        onchange={(event) => edit({ briefingModel: event.currentTarget.value })}
      >
        <option value="">{view.defaults.briefingModel}</option>
        {#each models as model (model)}
          <option value={model}>{model}</option>
        {/each}
      </select>
    </div>

    <BriefingHoursPicker
      hours={fields.briefingHours}
      defaults={view.defaults.briefingHours}
      disabled={!canEdit || busy}
      onChange={(briefingHours) => edit({ briefingHours })}
    />

    <div class="auth-field">
      <label for="timeZone">Time zone</label>
      <input
        id="timeZone"
        data-part="workspace-time-zone"
        list="time-zones"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        disabled={!canEdit || busy}
        placeholder={view.defaults.timeZone}
        value={fields.timeZone}
        oninput={(event) => edit({ timeZone: event.currentTarget.value })}
      />
      <datalist id="time-zones">
        {#each timeZones as zone (zone)}
          <option value={zone}></option>
        {/each}
      </datalist>
    </div>

    {#if problem !== null}
      <p class="auth-error" role="alert">{problem}</p>
    {/if}

    {#if canEdit}
      <div class="actions" data-part="workspace-budgets-actions">
        <p class="muted" role="status">{saved ? 'Saved' : ''}</p>
        <button type="submit" class="auth-button" disabled={busy}>Save</button>
      </div>
    {/if}
  </form>
{/if}

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .muted {
    color: var(--ink-muted);
  }

  select {
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
    font: inherit;
  }

  select[data-default],
  select:disabled,
  input:disabled {
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
