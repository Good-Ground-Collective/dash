<script lang="ts">
  let {
    checked = $bindable(false),
    disabled,
    label,
    explanation,
  }: {
    checked?: boolean;
    disabled: boolean;
    /** What the person is allowing, which is the control's accessible name. */
    label: string;
    /** What allowing it means. */
    explanation: string;
  } = $props();
</script>

<label class="permission">
  <input type="checkbox" bind:checked {disabled} />
  <span>
    <span class="permission-label">{label}</span>
    <span class="hint">{explanation}</span>
  </span>
</label>

<style>
  .permission {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .permission input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: var(--border-hairline);
    accent-color: var(--ink);
  }

  .permission > span {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .permission-label {
    font-weight: var(--font-weight-medium);
  }

  .hint {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }
</style>
