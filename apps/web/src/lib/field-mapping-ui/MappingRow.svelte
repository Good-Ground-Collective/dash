<script lang="ts">
  let {
    id,
    label,
    detail,
    value,
    options,
    disabled,
    selectLocked = false,
    changed,
    loadProblem = null,
    onchoose,
    onreset,
    onretry,
  }: {
    id: string;
    label: string;
    detail?: string | undefined;
    value: string;
    options: readonly { value: string; label: string }[];
    /** Whether a change is in progress, which locks the select and Reset. */
    disabled: boolean;
    /** Locks only the select, for when its options can't be offered. */
    selectLocked?: boolean;
    /** Whether the person chose this, so it can go back to the default. */
    changed: boolean;
    /** Why the row's options couldn't be read, when they couldn't. */
    loadProblem?: string | null;
    /** Saves the pick, answering why it couldn't or null. */
    onchoose: (picked: string) => Promise<string | null>;
    onreset: () => Promise<string | null>;
    onretry?: (() => void) | undefined;
  } = $props();

  let problem = $state<string | null>(null);
  const shown = $derived(problem ?? loadProblem);
</script>

<li data-row={label}>
  <div class="who">
    <label class="name" for={id}>{label}</label>
    {#if detail !== undefined}
      <span class="detail">{detail}</span>
    {/if}
  </div>
  <div class="controls stacked">
    <select
      {id}
      {value}
      disabled={disabled || selectLocked}
      onchange={async (event) => {
        const select = event.currentTarget;
        problem = null;
        problem = await onchoose(select.value);
        if (problem !== null) select.value = value;
      }}
    >
      {#each options as option (option.value)}
        <option value={option.value}>{option.label}</option>
      {/each}
    </select>
    {#if changed}
      <button
        class="auth-button quiet reset"
        type="button"
        {disabled}
        onclick={async () => {
          problem = null;
          problem = await onreset();
        }}
      >
        Reset to default<span class="visually-hidden">
          for {label}
        </span>
      </button>
    {/if}
    {#if loadProblem !== null && onretry !== undefined}
      <button class="auth-button quiet reset" type="button" onclick={onretry}>
        Try again
      </button>
    {/if}
  </div>
  <div role="alert" class="problem">
    {#if shown !== null}
      <p class="auth-error">{shown}</p>
    {/if}
  </div>
</li>

<style>
  li > .who,
  li > .controls.stacked,
  li > .problem {
    flex: 1 1 100%;
  }

  li > .controls.stacked {
    flex-wrap: nowrap;
    justify-content: space-between;
  }

  select {
    max-width: 20rem;
  }

  .reset {
    flex: none;
    margin-left: auto;
  }

  .reset + .reset {
    margin-left: 0;
  }

  .problem:empty {
    display: none;
  }

  @media (width < 40rem) {
    li > .controls.stacked:has(> .reset + .reset) {
      flex-wrap: wrap;
    }

    .controls.stacked > select:has(~ .reset + .reset) {
      flex-basis: 100%;
    }
  }
</style>
