<script lang="ts">
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';

  /** The line that says picker mode is on and how to use it, with Done where a screen has a pointer. On a phone the Comment button is the way out, so it has no Done. */
  let {
    phone,
    ondone,
  }: {
    phone: boolean;
    ondone: () => void;
  } = $props();
</script>

<div class="bar" role="status" data-part="picker-bar">
  <span class="text">
    {phone ? ArtifactsWording.PICKER_ON_PHONE : ArtifactsWording.PICKER_ON}
  </span>
  {#if !phone}
    <button type="button" class="done" onclick={ondone}>
      {ArtifactsWording.DONE}
    </button>
  {/if}
</div>

<style>
  .bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-sm);
  }

  .text {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .done {
    flex: none;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid currentcolor;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }
</style>
