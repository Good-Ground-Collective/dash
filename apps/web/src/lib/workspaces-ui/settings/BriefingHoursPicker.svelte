<script lang="ts">
  let {
    hours,
    defaults,
    disabled,
    onChange,
  }: {
    hours: number[];
    /** Marked while no hour is chosen, as a field's placeholder would show them. */
    defaults: number[];
    disabled: boolean;
    onChange: (hours: number[]) => void;
  } = $props();

  const everyHour = Array.from({ length: 24 }, (_, hour) => hour);

  const toggle = (hour: number): void => {
    onChange(
      hours.includes(hour)
        ? hours.filter((chosen) => chosen !== hour)
        : [...hours, hour].sort((a, b) => a - b),
    );
  };
</script>

<fieldset data-part="briefing-hours" {disabled}>
  <legend>Briefing hours</legend>
  <div class="hours">
    {#each everyHour as hour (hour)}
      {@const name = String(hour).padStart(2, '0')}
      {@const isDefault = hours.length === 0 && defaults.includes(hour)}
      <button
        type="button"
        class="hour"
        data-part="briefing-hour"
        data-default={isDefault ? '' : undefined}
        aria-label={isDefault ? `${name}:00, default` : `${name}:00`}
        aria-pressed={hours.includes(hour)}
        onclick={() => toggle(hour)}
      >
        {name}
      </button>
    {/each}
  </div>
</fieldset>

<style>
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: var(--space-1);
    padding: 0;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .hours {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--touch-target), 1fr));
    gap: var(--space-2);
  }

  .hour {
    min-height: var(--touch-target);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
    font-size: var(--font-size-sm);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }

  .hour[data-default] {
    border-style: dashed;
    border-color: var(--ink-muted);
    color: var(--ink-muted);
  }

  .hour[aria-pressed='true'] {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--bg);
  }

  .hour:disabled {
    opacity: 0.6;
    cursor: default;
  }
</style>
