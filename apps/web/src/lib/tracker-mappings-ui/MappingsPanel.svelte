<script lang="ts">
  import { onMount } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import type { TrackerMappingSummary } from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
  import { HttpTrackerMappings } from '#lib/api/tracker-mappings/tracker-mappings.ts';
  import { getLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import { ObjectivesLiveEvents } from '#lib/objectives/objectives-live-events.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import { MappingScopes } from '#lib/tracker-mappings/mapping-scopes.ts';

  let { provider }: { provider: TrackerMappingSummary['provider'] } = $props();

  const client = HttpTrackerMappings.inBrowser({ baseUrl: API_BASE_URL });
  const liveEvents = getLiveEventStream();

  let mappings = $state<TrackerMappingSummary[] | null>(null);
  let failed = $state(false);

  const rows = $derived(
    mappings?.filter((mapping) => mapping.provider === provider) ?? null,
  );
  const listName = $derived(
    provider === 'github' ? 'GitHub mappings' : 'Jira mappings',
  );

  const load = async (): Promise<void> => {
    mappings = (await client.list()).mappings;
    failed = false;
  };

  onMount(() => {
    void load().catch(() => {
      failed = true;
    });
  });

  $effect(() =>
    new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [ObjectivesLiveEvents.SYNCED],
      refresh: load,
    }).start(),
  );
</script>

<section data-part="mappings-panel" aria-labelledby="mappings-title">
  <header data-part="mappings-header">
    <h2 id="mappings-title" data-part="mappings-title">Mappings</h2>
    {#if rows !== null && rows.length > 0}
      <Chip tone="neutral">{rows.length}</Chip>
    {/if}
  </header>

  {#if failed}
    <p data-part="mappings-note">
      Mission Control didn’t list your mappings. Reload to try again.
    </p>
  {:else if rows === null}
    <p data-part="mappings-note">Checking for mappings…</p>
  {:else if rows.length === 0}
    <p data-part="mappings-note">No mappings yet.</p>
  {:else}
    <ul data-part="mappings-list" aria-label={listName}>
      {#each rows as mapping (mapping.id)}
        <li data-part="mappings-item">
          <a data-part="mappings-row" href={MappingScopes.href(mapping)}>
            {#if mapping.unmappedCount > 0}
              <Chip tone="warn">{mapping.unmappedCount} unmapped</Chip>
            {:else}
              <Chip tone="neutral">Mapped</Chip>
            {/if}
            <span data-part="mappings-who">
              <span data-part="mappings-name">{mapping.title}</span>
              <span data-part="mappings-detail">
                {MappingScopes.detail(mapping)}
              </span>
            </span>
            <span data-part="mappings-arrow">
              <SolidIcon name="arrow" />
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  [data-part='mappings-panel'] {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  [data-part='mappings-header'] {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  [data-part='mappings-title'] {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  [data-part='mappings-note'],
  [data-part='mappings-detail'],
  [data-part='mappings-arrow'] {
    color: var(--ink-muted);
  }

  [data-part='mappings-list'] {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  [data-part='mappings-item'] + [data-part='mappings-item'] {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  [data-part='mappings-row'] {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    color: var(--ink);
    text-decoration: none;
  }

  [data-part='mappings-row']:hover {
    background: var(--faint);
  }

  [data-part='mappings-who'] {
    display: grid;
    flex: 1;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  [data-part='mappings-name'] {
    font-weight: var(--font-weight-medium);
  }

  [data-part='mappings-detail'] {
    font-size: var(--font-size-sm);
  }

  [data-part='mappings-arrow'] {
    display: inline-flex;
    flex: none;
  }
</style>
