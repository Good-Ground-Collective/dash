<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpArtifactLibrary } from '#lib/api/artifacts/http-artifact-library.ts';
  import { ArtifactLibraryFilter } from '#lib/artifacts/library/artifact-library-filter.ts';
  import { ArtifactLibraryPagerSvelte } from '#lib/artifacts/library/artifact-library-pager.svelte.ts';
  import { ArtifactLibraryRows } from '#lib/artifacts/library/artifact-library-rows.ts';
  import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
  import { ClockRefresh } from '#lib/clock/clock-refresh.ts';
  import type { ArtifactListPageData } from '#lib/server/artifacts/artifact-list-loader.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  /** Everything published in the person's active workspace, newest first, whether or not a question or a ticket mentions it. The filter is the address's `kind` and `query`, so a filtered list can be linked and reloaded; later pages load into the list on request. Make it again for each filter, as the pager starts from the first page. */
  let { data }: { data: ArtifactListPageData } = $props();

  const filter = untrack(() => data.filter);
  const list = untrack(() => data.list);
  const pager = new ArtifactLibraryPagerSvelte({
    initial:
      list.status === 'loaded' ? list.page : { artifacts: [], next: null },
    filter,
    reads: HttpArtifactLibrary.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let now = $state(new Date());
  let form = $state<HTMLFormElement | null>(null);

  let rows = $derived(
    ArtifactLibraryRows.of({ artifacts: pager.artifacts, now }),
  );
  const narrowed = ArtifactLibraryFilter.narrows(filter);

  onMount(() =>
    new ClockRefresh({
      refresh: () => {
        now = new Date();
      },
    }).start(),
  );
</script>

<section class="library" data-part="artifact-library">
  <header class="intro">
    <h1>{ArtifactLibraryWording.HEADING}</h1>
    {#if list.status !== 'no-active-workspace'}
      <p class="muted">{ArtifactLibraryWording.INTRO}</p>
    {/if}
  </header>

  {#if list.status === 'no-active-workspace'}
    <p class="notice" role="status">
      {ArtifactLibraryWording.NO_ACTIVE_WORKSPACE}
    </p>
  {:else}
    <form
      class="filters"
      method="GET"
      action="/artifacts"
      role="search"
      bind:this={form}
      data-part="artifact-filters"
    >
      <label class="field">
        <span>{ArtifactLibraryWording.KIND_LABEL}</span>
        <select name="kind" onchange={() => form?.requestSubmit()}>
          <option value="" selected={filter.kind === null}>
            {ArtifactLibraryWording.ALL_KINDS}
          </option>
          {#each ArtifactLibraryFilter.KINDS as kind (kind)}
            <option value={kind} selected={filter.kind === kind}>
              {ArtifactLibraryWording.kind(kind)}
            </option>
          {/each}
        </select>
      </label>
      <label class="field grow">
        <span>{ArtifactLibraryWording.SEARCH_LABEL}</span>
        <input
          type="search"
          name="query"
          value={filter.query}
          maxlength={ArtifactLibraryFilter.MAX_QUERY}
          autocomplete="off"
        />
      </label>
      <button type="submit" class="action">
        {ArtifactLibraryWording.SEARCH}
      </button>
      {#if narrowed}
        <a class="action quiet" href="/artifacts">
          {ArtifactLibraryWording.CLEAR}
        </a>
      {/if}
    </form>

    {#if list.status === 'failed'}
      <p class="notice" role="alert" data-part="artifact-library-failed">
        {ArtifactLibraryWording.FAILED}
      </p>
    {:else if rows.length === 0}
      <p class="notice" data-part="artifact-library-empty">
        {narrowed
          ? ArtifactLibraryWording.EMPTY_FILTERED
          : ArtifactLibraryWording.EMPTY}
      </p>
    {:else}
      <ul class="rows" data-part="artifact-rows">
        {#each rows as row (row.id)}
          <li data-artifact={row.id}>
            <a class="row" href={row.href}>
              <span class="thumb" aria-hidden="true">
                {#if row.thumbnailUrl !== null}
                  <img
                    src={row.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                {/if}
              </span>
              <span class="text">
                <span class="title" data-part="artifact-title">
                  {row.title}
                </span>
                <span class="byline" data-part="artifact-byline">
                  {row.byline}
                </span>
                <span class="meta" data-part="artifact-meta">{row.meta}</span>
              </span>
              <span class="kind" data-part="artifact-kind">
                <AgentTonePill label={row.kind} tone="muted" />
              </span>
            </a>
          </li>
        {/each}
      </ul>
      {#if pager.failed}
        <p class="notice" role="alert" data-part="artifact-more-failed">
          {ArtifactLibraryWording.LOAD_MORE_FAILED}
        </p>
      {/if}
      {#if pager.hasMore}
        <button
          type="button"
          class="action more"
          disabled={pager.loading}
          onclick={() => pager.loadMore()}
        >
          {pager.loading
            ? ArtifactLibraryWording.LOADING_MORE
            : ArtifactLibraryWording.LOAD_MORE}
        </button>
      {/if}
    {/if}
  {/if}
</section>

<style>
  .library {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-xl);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.015em;
    line-height: var(--line-height-tight);
  }

  .muted {
    margin-top: var(--space-1);
    color: var(--ink-muted);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-3);
  }

  .field {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .field.grow {
    flex: 1 1 14rem;
  }

  select,
  input {
    box-sizing: border-box;
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-md);
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    text-decoration: none;
    cursor: pointer;
  }

  .action:hover {
    background: var(--faint);
  }

  .action:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .action.quiet {
    border-color: transparent;
    background: none;
    color: var(--ink-muted);
  }

  .more {
    justify-self: center;
  }

  .notice {
    padding: var(--space-4);
    border: var(--border-hairline) dashed var(--line);
    border-radius: var(--radius-panel);
    color: var(--ink-muted);
  }

  .rows {
    display: grid;
    margin: 0;
    padding: 0 var(--space-4);
    list-style: none;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .rows li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: var(--touch-target);
    padding: var(--space-3) 0;
    color: var(--ink);
    text-decoration: none;
  }

  .row:hover .title {
    text-decoration: underline;
  }

  .thumb {
    display: block;
    flex: none;
    box-sizing: border-box;
    width: 4.5rem;
    height: 3rem;
    overflow: hidden;
    background: var(--faint);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }

  .text {
    display: grid;
    flex: 1 1 auto;
    gap: var(--space-1);
    min-width: 0;
  }

  .title {
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .byline,
  .meta {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .kind {
    flex: none;
  }
</style>
