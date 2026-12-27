<script lang="ts">
  import { enhance, type SubmitFunction } from '$app/forms';
  import SwitchButton from '#lib/presence-ui/SwitchButton.svelte';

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
  <SwitchButton type="submit" {on} aria-label={label} aria-disabled={busy} />
</form>

<style>
  form {
    flex: none;
  }
</style>
