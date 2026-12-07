<script lang="ts">
  import {
    ArtifactVariantChoices,
    type ArtifactVariantRef,
  } from '#lib/artifacts/artifact-variant-choices.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

  /** The artifacts a question is about, as static thumbnails: each one's title, version and open comments over a row of its variants. A variant that a Choose option stands for lights up with that option. Tapping a thumbnail opens the sheet at that variant; where the sheet can't show the artifact, or isn't drawn, tapping it picks the option instead. On a phone, an artifact designed only for the wide width offers "Open on desktop", which copies the Studio link. */
  let {
    ask,
    draft,
    locked,
    phone,
    onopen,
  }: {
    ask: NeedsYouAsk;
    draft: QuestionDraft;
    /** Whether the answer can no longer change, which leaves the thumbnails to look at. */
    locked: boolean;
    phone: boolean;
    /** Opens the sheet at a variant, given the button that was pressed. `null` while nothing draws the sheet, which leaves a thumbnail picking its option instead. */
    onopen:
      ((variant: ArtifactVariantRef, trigger: HTMLElement) => void) | null;
  } = $props();

  let artifacts = $derived(ask.artifacts ?? []);
  let copied = $state<'idle' | 'yes' | 'failed'>('idle');

  async function copyStudioLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(
        ArtifactsWording.studioLink({
          origin: window.location.origin,
          questionId: ask.questionId,
        }),
      );
      copied = 'yes';
    } catch {
      copied = 'failed';
    }
  }
</script>

{#each artifacts as artifact (artifact.artifactId)}
  <section
    class="artifact"
    aria-label={artifact.title}
    data-part="question-artifact"
  >
    <header class="head">
      <h3 class="title">{artifact.title}</h3>
      <p class="meta">
        <span data-part="artifact-version">
          {ArtifactsWording.version(artifact.version)}
        </span>
        <span aria-hidden="true">·</span>
        <span data-part="artifact-comments">
          {ArtifactsWording.openComments(artifact.openComments)}
        </span>
      </p>
    </header>
    <ul class="variants">
      {#each artifact.variants as variant (variant.key)}
        {@const choice = ArtifactVariantChoices.find(ask, {
          artifactId: artifact.artifactId,
          variantKey: variant.key,
        })}
        {@const url = ArtifactsWording.thumbnailUrl({ artifact, variant })}
        {@const opens =
          onopen !== null &&
          ArtifactsWording.opensInSheet({ artifacts: [artifact], phone })}
        {@const selected =
          choice !== null && draft.picked(choice.block).includes(choice.option)}
        <li>
          <figure
            class="variant"
            data-part="artifact-variant"
            data-variant={variant.key}
            data-selected={selected}
          >
            {#snippet picture()}
              {#if url === null}
                <span class="missing" data-part="thumbnail-missing">
                  {ArtifactsWording.THUMBNAIL_MISSING}
                </span>
              {:else}
                <img
                  src={url}
                  alt={ArtifactsWording.thumbnailAlt({ artifact, variant })}
                  loading="lazy"
                  decoding="async"
                />
              {/if}
              {#if choice?.recommended === true}
                <span class="badge" data-part="artifact-badge">
                  {ArtifactsWording.RECOMMENDED}
                </span>
              {/if}
            {/snippet}
            {#if opens}
              <button
                type="button"
                class="frame"
                aria-label={ArtifactsWording.openVariant(variant)}
                onclick={(event) =>
                  onopen?.(
                    {
                      artifactId: artifact.artifactId,
                      variantKey: variant.key,
                    },
                    event.currentTarget,
                  )}
              >
                {@render picture()}
              </button>
            {:else if choice !== null && !locked}
              <button
                type="button"
                class="frame"
                aria-pressed={selected}
                aria-label={ArtifactsWording.choose(variant)}
                onclick={() => draft.pick(choice.block, choice.option)}
                onfocus={() => draft.focus(choice.block)}
                onblur={() => draft.focus(null)}
              >
                {@render picture()}
              </button>
            {:else}
              <div class="frame">{@render picture()}</div>
            {/if}
            <figcaption>
              <span class="key">{variant.key}</span>
              {variant.label}
            </figcaption>
          </figure>
        </li>
      {/each}
    </ul>
    {#if phone && ArtifactsWording.isWideOnly(artifact)}
      <div class="wide-only" data-part="artifact-wide-only">
        <p class="hint">{ArtifactsWording.WIDE_ONLY}</p>
        <button type="button" class="desktop" onclick={copyStudioLink}>
          {ArtifactsWording.OPEN_ON_DESKTOP}
        </button>
        {#if copied !== 'idle'}
          <p class="hint" role="status">
            {copied === 'yes'
              ? ArtifactsWording.LINK_COPIED
              : ArtifactsWording.LINK_NOT_COPIED}
          </p>
        {/if}
      </div>
    {/if}
  </section>
{/each}

<style>
  .artifact {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-3);
  }

  .title {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .meta {
    display: flex;
    gap: var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .variants {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .variants li {
    min-width: 0;
  }

  .variant {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    margin: 0;
  }

  .frame {
    position: relative;
    display: block;
    width: 100%;
    height: 9.375rem;
    padding: 0;
    overflow: hidden;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--faint);
    color: var(--ink);
    font: inherit;
  }

  button.frame {
    cursor: pointer;
  }

  button.frame:hover {
    border-color: var(--ink-muted);
  }

  .variant[data-selected='true'] .frame {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top;
  }

  .missing {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    padding: var(--space-2);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    text-align: center;
  }

  .badge {
    position: absolute;
    top: var(--space-1);
    right: var(--space-1);
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--ink);
    color: var(--surface);
    font-size: 0.625rem;
    font-weight: 700;
  }

  figcaption {
    font-size: var(--font-size-xs);
    overflow-wrap: anywhere;
  }

  .key {
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .wide-only {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }

  .hint {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .desktop {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  @media (width < 40rem) {
    .frame {
      height: 8rem;
    }
  }
</style>
