<script lang="ts">
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /** Close, at the end of the top bar of Studio in a dialog. */
  let {
    alone,
    onclick,
  }: {
    /** Whether no switches sit before it, so it moves to the end of the bar by itself. */
    alone: boolean;
    onclick: () => void;
  } = $props();
</script>

<button
  type="button"
  class="close"
  class:alone
  aria-label={StudioWording.CLOSE}
  data-part="studio-close"
  {onclick}
>
  <SolidIcon name="close" />
</button>

<style>
  .close {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink);
    cursor: pointer;
  }

  .close.alone {
    margin-left: auto;
  }

  .close:hover {
    background: var(--faint);
  }
</style>
