<script lang="ts">
  import { RadioGroup } from 'bits-ui';
  import {
    type CharacterHue,
    characterHueSchema,
  } from '#lib/theme/character-hue.ts';

  let { value = $bindable() }: { value: CharacterHue } = $props();
</script>

<div class="hue-field">
  <span class="label" id="hue-label">Colour</span>
  <RadioGroup.Root
    class="hues"
    aria-labelledby="hue-label"
    {value}
    onValueChange={(next) => (value = characterHueSchema.parse(next))}
  >
    {#each characterHueSchema.options as hue (hue)}
      <RadioGroup.Item value={hue}>
        {#snippet child({ props: itemProps, checked })}
          <button
            {...itemProps}
            type="button"
            class="hue"
            class:checked
            aria-label={hue}
          >
            <span
              class="swatch"
              style:background={`var(--char-${hue}-bg)`}
              style:color={`var(--char-${hue}-fg)`}
            ></span>
          </button>
        {/snippet}
      </RadioGroup.Item>
    {/each}
  </RadioGroup.Root>
</div>

<style>
  .hue-field {
    display: grid;
    gap: var(--space-1);
  }

  .label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  :global(.hues) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .hue {
    display: inline-grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    background: transparent;
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .hue.checked {
    border-color: var(--ink);
  }

  .swatch {
    width: 1.75rem;
    height: 1.75rem;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
  }
</style>
