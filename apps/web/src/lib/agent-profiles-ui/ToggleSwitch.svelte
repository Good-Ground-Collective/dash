<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import AwayTrack from '#lib/presence-ui/AwayTrack.svelte';

  /** A switch that saves as it is flipped: it posts `fields` with the state being asked for under `name`. */
  let {
    action,
    label,
    on,
    name = 'enabled',
    fields = {},
    busy,
    submit,
  }: {
    action: string;
    label: string;
    on: boolean;
    name?: string;
    fields?: Record<string, string>;
    busy: boolean;
    submit: SubmitFunction;
  } = $props();
</script>

<form method="POST" {action} use:enhance={submit}>
  {#each Object.entries(fields) as [field, value] (field)}
    <input type="hidden" name={field} {value} />
  {/each}
  <input type="hidden" {name} value={String(!on)} />
  <button
    type="submit"
    role="switch"
    aria-checked={on}
    aria-label={label}
    aria-disabled={busy}
  >
    <AwayTrack {on} />
  </button>
</form>

<style>
  form {
    flex: none;
  }

  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    cursor: pointer;
  }
</style>
