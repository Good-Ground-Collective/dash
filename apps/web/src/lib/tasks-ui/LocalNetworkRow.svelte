<script lang="ts">
  import SwitchButton from '#lib/presence-ui/SwitchButton.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import { LocalNetworkWording } from '#lib/tasks/local-network-wording.ts';

  /** The switch that lets a task onto the local network. Its form posts `network` only while it is on. */
  let {
    id,
    on,
    onchange,
  }: { id: string; on: boolean; onchange: (on: boolean) => void } = $props();
</script>

<div class="row" data-part="local-network">
  <label for={id}>
    <SolidIcon name="network" />
    {LocalNetworkWording.LABEL}
  </label>
  <SwitchButton {id} {on} type="button" onclick={() => onchange(!on)} />
  {#if on}
    <input type="hidden" name="network" value="local" />
  {/if}
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }
</style>
