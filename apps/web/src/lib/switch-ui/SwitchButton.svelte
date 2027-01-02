<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import SwitchTrack from '#lib/switch-ui/SwitchTrack.svelte';

  /** A switch with a touch-sized target. Its name, and what flipping it does, come from the attributes passed on. */
  let {
    on,
    ...attributes
  }: { on: boolean } & Omit<HTMLButtonAttributes, 'role' | 'aria-checked'> =
    $props();
</script>

<button {...attributes} role="switch" aria-checked={on}>
  <SwitchTrack {on} />
</button>

<style>
  button {
    flex: none;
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
