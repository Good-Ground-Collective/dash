<script lang="ts">
  import { Checkbox } from 'bits-ui';
  import { selectableApiKeyScopeSchema } from '#lib/api/service-account-contracts.ts';
  import { serviceAccountWording } from '#lib/service-accounts/service-account-wording.ts';

  let { value = $bindable() }: { value: string[] } = $props();
</script>

<fieldset class="scopes">
  <legend>Its keys may</legend>
  <Checkbox.Group bind:value name="scopes">
    {#each selectableApiKeyScopeSchema.options as scope (scope)}
      <label class="scope">
        <Checkbox.Root value={scope}>
          {#snippet child({ props: boxProps, checked })}
            <button {...boxProps} type="button" class="box" class:checked>
              {#if checked}
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M3.5 8.5l3 3 6-7"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              {/if}
            </button>
          {/snippet}
        </Checkbox.Root>
        <span>
          <span class="scope-label">
            {serviceAccountWording.scopeLabel(scope)}
          </span>
          <code>{scope}</code>
          <span class="scope-detail">
            {serviceAccountWording.scopeDescription(scope)}
          </span>
        </span>
      </label>
    {/each}
  </Checkbox.Group>
</fieldset>

<style>
  .scopes {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: var(--space-2);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .scope {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-1) 0;
    cursor: pointer;
  }

  .scope > span {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-2);
    min-width: 0;
  }

  .scope-label {
    font-weight: var(--font-weight-medium);
  }

  .scope-detail {
    flex-basis: 100%;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .box {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: var(--border-hairline);
    padding: 0;
    background: var(--bg);
    border: var(--border-hairline) solid var(--line);
    border-radius: calc(var(--radius-control) / 2);
    cursor: pointer;
  }

  .box.checked {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--bg);
  }

  .box svg {
    width: 0.875rem;
    height: 0.875rem;
  }
</style>
