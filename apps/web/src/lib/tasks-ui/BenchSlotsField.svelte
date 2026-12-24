<script lang="ts">
  import {
    type TaskBench,
    taskBenchSlotRange,
  } from '#lib/api/tasks/task-contracts.ts';
  import { loadedSlotsFieldName } from '#lib/tasks/task-settings-forms.ts';
  import { TaskWording } from '#lib/tasks/task-wording.ts';

  let {
    benchId,
    maxSlots,
    slots,
    refusal,
  }: {
    benchId: string;
    maxSlots: number;
    slots: TaskBench['slots'];
    /** Why Mission Control refused the slots last asked for. */
    refusal: string | undefined;
  } = $props();

  /** Empty for the default, which Mission Control reports as its number. */
  const chosen = $derived(
    maxSlots === taskBenchSlotRange.default ? '' : String(maxSlots),
  );
</script>

<div class="auth-field">
  <label for="maxSlots-{benchId}">Slots</label>
  <div class="row">
    {#if slots !== undefined}
      <span class="pill">{TaskWording.slotsInUse(slots)}</span>
    {/if}
    <input type="hidden" name={loadedSlotsFieldName} value={chosen} />
    <input
      id="maxSlots-{benchId}"
      name="maxSlots"
      type="number"
      inputmode="numeric"
      step="1"
      min={taskBenchSlotRange.min}
      max={taskBenchSlotRange.max}
      placeholder={String(taskBenchSlotRange.default)}
      value={chosen}
      aria-invalid={refusal !== undefined}
      aria-describedby={refusal === undefined
        ? undefined
        : `maxSlots-${benchId}-refusal`}
    />
  </div>
  {#if refusal !== undefined}
    <p class="auth-error" id="maxSlots-{benchId}-refusal" role="alert">
      {refusal}
    </p>
  {/if}
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .row input[type='number'] {
    flex: 1;
    min-width: 0;
  }

  .pill {
    flex: none;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }
</style>
