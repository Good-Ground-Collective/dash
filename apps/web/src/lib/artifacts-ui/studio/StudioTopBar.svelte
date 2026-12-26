<script lang="ts">
  import type {
    StudioModel,
    StudioViewChoice,
    StudioWidth,
  } from '#lib/artifacts/studio/studio-view-model.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
  import StudioCloseButton from '#lib/artifacts-ui/studio/StudioCloseButton.svelte';
  import StudioVersionMenu from '#lib/artifacts-ui/studio/StudioVersionMenu.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  /**
   * The bar across the top of Studio: the way Home on a desktop, where Studio stands in for the
   * main bar, the way back to Needs you, who asked what and when, then the switches for the view,
   * the width and the version. Without an artifact to switch, only the first half shows. In a
   * dialog, Close at the end stands in for both ways back.
   */
  let {
    card,
    now,
    backHref,
    onback,
    model,
    onview,
    onwidth,
    onversion,
    picking,
    ontogglepicker,
  }: {
    card: OpenQuestion;
    now: Date;
    /** `null` in a dialog, which has a Close button where the page has the way back. */
    backHref: string | null;
    /** Called when the back link or Close is pressed. */
    onback: () => void;
    /** `null` when the question has no artifact. */
    model: StudioModel | null;
    onview: (choice: StudioViewChoice) => void;
    onwidth: (width: StudioWidth) => void;
    /** `null` goes back to following the newest version. */
    onversion: (version: number | null) => void;
    picking: boolean;
    ontogglepicker: () => void;
  } = $props();

  let heading = $derived(
    QuestionMarkdown.summary(card.ask.questions[0]?.question ?? ''),
  );
</script>

<header class="bar" data-part="studio-top-bar">
  {#if backHref !== null}
    <a class="home" href="/">Dash</a>
    <a
      class="back"
      href={backHref}
      onclick={(event) => {
        if (StudioRoutes.isPlainClick(event)) onback();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m15 18-6-6 6-6" />
      </svg>
      {StudioWording.backLabel(backHref)}
    </a>
    <span class="rule" aria-hidden="true"></span>
  {/if}
  <NeedsYouItemMark item={card.item} size={28} />
  <div class="title">
    <svelte:element this={backHref === null ? 'h2' : 'h1'} class="heading">
      {heading}
    </svelte:element>
    <p class="byline" data-part="studio-byline">
      {StudioWording.byline({ question: card, now })}
    </p>
  </div>

  {#if model !== null}
    <div class="switches">
      {#if model.views.length > 0}
        <div
          class="segmented"
          role="group"
          aria-label={StudioWording.VIEW_LABEL}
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
        <SolidIcon name="comment" />
        {ArtifactsWording.COMMENT}
      </button>
    </div>
  {/if}
  {#if backHref === null}
    <StudioCloseButton alone={model === null} onclick={onback} />
  {/if}
</header>

<style>
  .bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
    min-height: 3.75rem;
    padding: var(--space-1) var(--space-4);
    border-bottom: var(--border-divider) solid var(--line-divider);
    background: var(--surface);
  }

  .home {
    display: none;
    flex: none;
    align-items: center;
    min-height: var(--touch-target);
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    letter-spacing: -0.01em;
    color: var(--ink);
    text-decoration: none;
  }

  @media (width >= 73rem) {
    .home {
      display: inline-flex;
    }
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

  .rule {
    flex: none;
    width: 1px;
    height: 1.5rem;
    background: var(--line-divider);
  }

  .title {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: var(--line-height-tight);
  }

  .heading {
    overflow: hidden;
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .byline {
    overflow: hidden;
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .switches {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-3);
    margin-left: auto;
  }

  .segmented {
    display: flex;
    gap: 3px;
    padding: 3px;
    border-radius: var(--radius-control);
    background: var(--faint);
  }

  .segmented button {
    min-height: 2.25rem;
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
    gap: var(--space-2);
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
