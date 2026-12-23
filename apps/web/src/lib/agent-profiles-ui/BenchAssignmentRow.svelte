<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance, type SubmitFunction } from '$app/forms';
  import ToggleSwitch from '#lib/agent-profiles-ui/ToggleSwitch.svelte';
  import type { BenchChoice } from '#lib/agent-profiles/agent-profile-view.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';

  let {
    bench,
    busy,
    submit,
  }: {
    bench: BenchChoice;
    busy: boolean;
    submit: SubmitFunction;
  } = $props();
</script>

<li aria-label={bench.name}>
  <div class="top">
    <span class="name">{bench.name}</span>
    <ToggleSwitch
      action="?/bench"
      label="Assign {bench.name}"
      on={bench.assigned}
      name="assigned"
      fields={{ benchId: bench.id }}
      {busy}
      {submit}
    />
  </div>
  {#if bench.assigned}
    <div class="standing">
      {#if bench.isDefault}
        <Chip tone="neutral">Default</Chip>
      {:else}
        <form method="POST" action="?/defaultBench" use:enhance={submit}>
          <input type="hidden" name="benchId" value={bench.id} />
          <button
            class="auth-button quiet small"
            type="submit"
            aria-disabled={busy}
          >
            Make default
          </button>
        </form>
      {/if}
    </div>
  {/if}
</li>

<style>
  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) 0;
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .name {
    min-width: 0;
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .standing {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--touch-target);
  }

  form {
    margin-left: auto;
  }
</style>
