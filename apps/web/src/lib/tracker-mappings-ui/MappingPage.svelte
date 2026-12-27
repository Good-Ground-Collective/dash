<script lang="ts">
  import type { MappingPageState } from '#lib/server/tracker-mappings/mapping-page-loader.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import MappingStatuses from '#lib/tracker-mappings-ui/MappingStatuses.svelte';

  let {
    state: page,
    back,
  }: {
    state: MappingPageState;
    back: { label: string; href: string };
  } = $props();
</script>

<a data-part="mapping-back" href={back.href}>
  <span data-part="mapping-back-arrow"><SolidIcon name="arrow" /></span>
  {back.label}
</a>

{#if page.status === 'loaded'}
  <div data-part="mapping-heading">
    <SettingsPageTitle title={page.mapping.title} />
    <p data-part="mapping-detail">{page.detail}</p>
  </div>
  {#key page.mapping.id}
    <MappingStatuses initial={page.mapping} />
  {/key}
{:else}
  <p data-part="mapping-failed">
    Mission Control didn’t send this mapping. Reload to try again.
  </p>
{/if}

<style>
  [data-part='mapping-back'] {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    gap: var(--space-2);
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    text-decoration: none;
  }

  [data-part='mapping-back']:hover {
    color: var(--ink);
  }

  [data-part='mapping-back-arrow'] {
    display: inline-flex;
    transform: scaleX(-1);
  }

  [data-part='mapping-heading'] {
    display: grid;
    gap: var(--space-1);
  }

  [data-part='mapping-detail'],
  [data-part='mapping-failed'] {
    color: var(--ink-muted);
  }
</style>
