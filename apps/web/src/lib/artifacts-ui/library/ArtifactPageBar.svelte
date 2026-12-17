<script lang="ts">
  import { ArtifactLibraryWording } from '#lib/artifacts/library/artifact-library-wording.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type {
    StudioModel,
    StudioViewChoice,
    StudioWidth,
  } from '#lib/artifacts/studio/studio-view-model.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import StudioVersionMenu from '#lib/artifacts-ui/studio/StudioVersionMenu.svelte';

  /** The top of an artifact's page: the way back to the list, what the artifact is and who made it, the link to the question that shows it when one is open, then the switches for the variant, the width and the version. A variant and a width are only offered when there is something to switch. */
  let {
    title,
    byline,
    questionHref,
    model,
    onview,
    onwidth,
    onversion,
    picking,
    ontogglepicker,
  }: {
    title: string;
    byline: string;
    /** Where the open question that shows the artifact is, `null` when none is open. */
    questionHref: string | null;
    model: StudioModel;
    onview: (choice: StudioViewChoice) => void;
    onwidth: (width: StudioWidth) => void;
    /** `null` goes back to following the newest version. */
    onversion: (version: number | null) => void;
    picking: boolean;
    ontogglepicker: () => void;
  } = $props();
</script>

<header class="bar" data-part="artifact-bar">
  <a class="back" href="/artifacts">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m15 18-6-6 6-6" />
    </svg>
    {ArtifactLibraryWording.BACK}
  </a>
  <div class="title">
    <h1>{title}</h1>
    <p class="byline" data-part="artifact-byline">{byline}</p>
  </div>
  {#if questionHref !== null}
    <a class="question" href={questionHref} data-part="artifact-question">
      {ArtifactLibraryWording.OPEN_QUESTION}
    </a>
  {/if}
  <div class="switches">
    {#if model.views.length > 0}
      <div
        class="segmented"
        role="group"
        aria-label={ArtifactLibraryWording.VARIANT_LABEL}
      >
        {#each model.views as option (option.id)}
          <button
            type="button"
            aria-pressed={option.selected}
            onclick={() => onview(option.choice)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    {/if}
    {#if model.widths.length > 0}
      <div
        class="segmented"
        role="group"
        aria-label={StudioWording.WIDTH_LABEL}
      >
        {#each model.widths as option (option.width)}
          <button
            type="button"
            aria-pressed={model.width === option.width}
            disabled={!option.enabled}
            onclick={() => onwidth(option.width)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    {/if}
    <StudioVersionMenu
      label={model.versionLabel}
      versions={model.versions}
      shown={model.shownVersion}
      latest={model.latestVersion}
      onchoose={onversion}
    />
    <button
      type="button"
      class="comment"
      aria-pressed={picking}
      onclick={ontogglepicker}
    >
      {ArtifactsWording.COMMENT}
    </button>
  </div>
</header>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
  }

  .back {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--touch-target);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    text-decoration: none;
  }

  .back:hover {
    color: var(--ink-muted);
  }

  .back svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
  }

  .title {
    display: flex;
    flex: 1 1 14rem;
    flex-direction: column;
    min-width: 0;
    line-height: var(--line-height-tight);
  }

  h1 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .byline {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .question {
    display: inline-flex;
    flex: 1 1 100%;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font-weight: var(--font-weight-semibold);
    text-decoration: none;
  }

  .question:hover {
    background: var(--faint);
  }

  .switches {
    display: flex;
    flex: 1 1 100%;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .segmented {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    padding: 3px;
    border-radius: var(--radius-control);
    background: var(--faint);
  }

  .segmented button {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: calc(var(--radius-control) - 2px);
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .segmented button[aria-pressed='true'] {
    background: var(--surface);
    box-shadow: inset 0 0 0 var(--border-hairline) var(--ink);
    color: var(--ink);
    font-weight: var(--font-weight-semibold);
  }

  .segmented button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .comment {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .comment[aria-pressed='true'] {
    background: var(--ink);
    color: var(--surface);
  }
</style>
