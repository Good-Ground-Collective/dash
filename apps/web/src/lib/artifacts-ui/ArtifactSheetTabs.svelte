<script lang="ts">
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import type { NeedsYouAskArtifact } from '#lib/needs-you/needs-you-ask-contracts.ts';

  /** One tab per variant of the artifact, switching which variant the frame shows. The arrow keys move between tabs, as in any tab list. */
  let {
    variants,
    selected,
    panelId,
    onselect,
  }: {
    variants: NeedsYouAskArtifact['variants'];
    selected: string;
    /** The id of the panel the tabs control, which is the frame's. */
    panelId: string;
    onselect: (variantKey: string) => void;
  } = $props();

  const idPrefix = $props.id();

  let tabs = $state<HTMLButtonElement[]>([]);

  function move(index: number): void {
    const next = variants[(index + variants.length) % variants.length];
    if (next === undefined) return;
    onselect(next.key);
    tabs[(index + variants.length) % variants.length]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number): void {
    if (event.key === 'ArrowRight') move(index + 1);
    else if (event.key === 'ArrowLeft') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(variants.length - 1);
    else return;
    event.preventDefault();
  }
</script>

<div class="tabs" role="tablist" aria-label="Variants" data-part="sheet-tabs">
  {#each variants as variant, index (variant.key)}
    <button
      bind:this={tabs[index]}
      type="button"
      role="tab"
      class="tab"
      id={`${idPrefix}-${variant.key}`}
      aria-label={ArtifactSheetWording.tab(variant)}
      aria-selected={variant.key === selected}
      aria-controls={panelId}
      tabindex={variant.key === selected ? 0 : -1}
      onclick={() => onselect(variant.key)}
      onkeydown={(event) => onKeyDown(event, index)}
    >
      <span class="key" aria-hidden="true">{variant.key}</span>
      <span class="label">{variant.label}</span>
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    gap: var(--space-1);
    min-width: 0;
    padding: 0 var(--space-3);
    overflow-x: auto;
  }

  .tab {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .tab:hover {
    background: var(--faint);
  }

  .tab[aria-selected='true'] {
    border-color: var(--ink);
    background: var(--faint);
    color: var(--ink);
  }

  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    font-weight: 700;
  }
</style>
