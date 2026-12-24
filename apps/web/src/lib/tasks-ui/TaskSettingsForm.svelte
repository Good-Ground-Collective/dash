<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import BenchReadiness from '#lib/tasks-ui/BenchReadiness.svelte';
  import BenchSlotsField from '#lib/tasks-ui/BenchSlotsField.svelte';
  import { taskBenchLimitRanges } from '#lib/api/tasks/task-contracts.ts';
  import {
    loadedLimitFieldNames,
    taskLimitFields,
    type TaskLimitField,
    unreadableSlots,
  } from '#lib/tasks/task-settings-forms.ts';
  import type { TaskSettingsChoices } from '#lib/tasks/task-bench-choices.ts';

  let {
    choices,
    message,
    slotRefusals,
    saved,
  }: {
    choices: TaskSettingsChoices;
    /** Why the last save was refused, or `null`. */
    message: string | null;
    /** Why each bench's slots were refused, by bench id. */
    slotRefusals: Record<string, string>;
    /** Whether the last save went through. */
    saved: boolean;
  } = $props();

  const current = $derived(choices.defaultBenchId ?? '');
  const ranges = taskBenchLimitRanges;
  const fields: Record<TaskLimitField, { label: string; hint: string }> = {
    taskTimeLimitMinutes: {
      label: 'Task time limit (minutes)',
      hint: 'How long a research task may run from its start before it fails.',
    },
    chatSilenceLimitMinutes: {
      label: 'Chat silence limit (minutes)',
      hint: 'How long a chat may work without replying before it fails. It counts only time the agent works without replying; your own silence never ends a chat.',
    },
    chatIdleTimeoutMinutes: {
      label: 'Chat idle timeout (minutes)',
      hint: 'How long a chat waits for your reply after a turn before the runner exits. The chat can be resumed.',
    },
  };
  const slotsRefused = $derived(Object.keys(slotRefusals).length > 0);
  /**
   * Whether the form was edited (the default bench, a limit or slots) since the last result,
   * which makes that result stale.
   */
  let changed = $state(false);

  /** Posts each slots field that holds something other than a number as unreadable. */
  function markUnreadableSlots(form: HTMLFormElement, posted: FormData) {
    const inputs = form.querySelectorAll<HTMLInputElement>(
      'input[name="maxSlots"]',
    );
    posted.delete('maxSlots');
    for (const input of inputs) {
      posted.append(
        'maxSlots',
        input.validity.badInput ? unreadableSlots : input.value,
      );
    }
  }

  const submitted: SubmitFunction = ({ formElement, formData }) => {
    markUnreadableSlots(formElement, formData);
    return async ({ update }) => {
      await update({ reset: false });
      changed = false;
    };
  };
</script>

<form
  class="auth-form"
  method="POST"
  action="?/save"
  novalidate
  use:enhance={submitted}
  onchange={() => {
    changed = true;
  }}
>
  <fieldset>
    <legend>Default bench</legend>

    <label class="choice">
      <input
        type="radio"
        name="defaultBenchId"
        value=""
        checked={current === ''}
      />
      <span class="name">None</span>
    </label>

    {#each choices.benches as bench (bench.benchId)}
      <label class="choice">
        <input
          type="radio"
          name="defaultBenchId"
          value={bench.benchId}
          checked={current === bench.benchId}
          disabled={!bench.allowed && current !== bench.benchId}
        />
        <span class="body">
          <span class="name">{bench.name}</span>
          <BenchReadiness {bench} />
        </span>
      </label>
    {/each}
  </fieldset>

  {#each choices.limits as limit (limit.benchId)}
    {@const bench = choices.benches.find(
      (one) => one.benchId === limit.benchId,
    )}
    <fieldset>
      <legend>{bench?.name ?? 'Bench'} limits</legend>
      <input type="hidden" name="benchId" value={limit.benchId} />
      {#each taskLimitFields as name (name)}
        <div class="auth-field">
          <label for="{name}-{limit.benchId}">{fields[name].label}</label>
          <input
            type="hidden"
            name={loadedLimitFieldNames[name]}
            value={limit[name]}
          />
          <input
            id="{name}-{limit.benchId}"
            {name}
            type="number"
            inputmode="numeric"
            step="1"
            min={ranges[name].min}
            max={ranges[name].max}
            value={limit[name]}
            aria-describedby="{name}-{limit.benchId}-hint"
          />
          <span class="hint" id="{name}-{limit.benchId}-hint">
            {fields[name].hint}
            {ranges[name].min} to {ranges[name].max} minutes.
          </span>
        </div>
      {/each}
      <BenchSlotsField
        benchId={limit.benchId}
        maxSlots={limit.maxSlots}
        slots={bench?.slots}
        refusal={changed ? undefined : slotRefusals[limit.benchId]}
      />
    </fieldset>
  {/each}

  {#if !changed && message !== null && !slotsRefused}
    <p class="auth-error" role="alert">{message}</p>
  {:else if !changed && saved}
    <p class="saved" role="status">Saved</p>
  {/if}

  <button class="auth-button" type="submit">Save</button>
</form>

<style>
  fieldset {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: var(--space-2);
    font-weight: var(--font-weight-medium);
  }

  .choice {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .choice input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    accent-color: var(--ink);
  }

  .body {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .hint {
    overflow-wrap: anywhere;
  }

  .saved {
    color: var(--ok);
    font-size: var(--font-size-sm);
  }
</style>
