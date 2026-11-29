<script lang="ts">
  import { tick } from 'svelte';
  import type { CiView } from '#lib/github-feed/ci-view.ts';
  import type { FailingCheck } from '#lib/github-feed/ci-types.ts';
  import FailingCheckModal from '#lib/github-feed-ui/FailingCheckModal.svelte';
  import CiSlideOut from '#lib/github-feed-ui/CiSlideOut.svelte';
  import CiTiles from '#lib/github-feed-ui/CiTiles.svelte';
  import FeedRowLink from '#lib/github-feed-ui/FeedRowLink.svelte';
  import RepoStatusGrid from '#lib/github-feed-ui/RepoStatusGrid.svelte';
  import HomeSection from '#lib/home-ui/HomeSection.svelte';

  let { ci }: { ci: CiView } = $props();

  let failingCheck = $state<FailingCheck | null>(null);
  let openId = $state<string | null>(null);
  let opener: HTMLElement | null = null;
  let checkOpener: HTMLElement | null = null;

  let panel = $derived(openId === null ? null : ci.panel(openId));
  let squares = $derived(ci.squares);
  let attention = $derived(ci.needsLook);
  let releases = $derived(ci.releasesToday);

  function open(id: string, trigger: HTMLElement): void {
    opener = trigger;
    openId = id;
  }

  function openCheck(check: FailingCheck, trigger: HTMLElement): void {
    checkOpener = trigger;
    failingCheck = check;
  }

  async function closeCheck(): Promise<void> {
    failingCheck = null;
    await tick();
    checkOpener?.focus();
    checkOpener = null;
  }

  async function close(): Promise<void> {
    openId = null;
    await tick();
    opener?.focus();
    opener = null;
  }
</script>

<div class="columns">
  <div class="column main">
    <CiTiles tiles={ci.tiles} onOpen={open} />
    <HomeSection id="ci-grid-title" title="Default branches">
      {#snippet aside()}
        {squares.length} repos · watched checks only · choose a square
      {/snippet}
      <RepoStatusGrid {squares} onOpen={open} onOpenCheck={openCheck} />
    </HomeSection>
  </div>
  <div class="column side">
    <HomeSection id="ci-needs-look-title" title="Needs a look">
      {#snippet aside()}
        <a class="settings-link" href="/settings/watched-checks">
          Watched checks
        </a>
      {/snippet}
      {#if attention.length === 0}
        <p class="empty">Nothing you watch is failing.</p>
      {:else}
        <ul class="rows">
          {#each attention as line (line.id)}
            <li>
              <button
                type="button"
                class="line"
                onclick={(event) => {
                  if (line.failingCheck)
                    openCheck(line.failingCheck, event.currentTarget);
                  else open(line.panel, event.currentTarget);
                }}
              >
                <span class="line-title">{line.title}</span>
                <span class="line-detail">{line.detail}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </HomeSection>
    <HomeSection id="ci-releases-title" title="Releases today">
      {#if releases.length === 0}
        <p class="empty">Nothing has shipped today.</p>
      {:else}
        <ul class="rows">
          {#each releases as row (row.id)}
            <FeedRowLink {row} />
          {/each}
        </ul>
      {/if}
    </HomeSection>
  </div>
</div>

{#if panel !== null}
  <CiSlideOut {panel} onClose={close} onOpenCheck={openCheck} />
{/if}

{#if failingCheck !== null}
  <FailingCheckModal check={failingCheck} onClose={closeCheck} />
{/if}

<style>
  .columns {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-5);
  }

  .column {
    display: grid;
    gap: var(--space-4);
    min-width: 0;
  }

  .main {
    flex: 3 1 32rem;
  }

  .side {
    flex: 2 1 21rem;
  }

  .settings-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    min-width: var(--touch-target);
    color: var(--ink-muted);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .settings-link:hover {
    color: var(--ink);
  }

  .settings-link:focus-visible {
    color: var(--ink);
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  .empty {
    padding: var(--density-row-block) var(--density-row-inline);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li:not(:first-child) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-1) var(--space-3);
    width: 100%;
    min-height: var(--touch-target);
    padding: var(--density-row-block) var(--density-row-inline);
    background: transparent;
    border: 0;
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .line:hover {
    background: var(--faint);
  }

  .line-title {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .line-detail {
    font-size: var(--font-size-sm);
    color: var(--bad);
    font-weight: var(--font-weight-medium);
  }
</style>
