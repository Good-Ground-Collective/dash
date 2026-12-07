<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import type {
    ObjectiveArtifactRow,
    ObjectiveArtifactsHeading,
  } from '#lib/objectives/objective-activity-rows.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  /** What the person's agents published for the objective's tickets. An artifact attached to a question opens Studio on a desktop screen and the artifact sheet on a phone; one attached to none is only listed. On a phone, one made only for the wide width offers "Open on desktop", which copies the Studio link, as a question card does. */
  let {
    artifacts,
    heading,
  }: {
    artifacts: ObjectiveArtifactRow[];
    heading: ObjectiveArtifactsHeading;
  } = $props();

  const sheet = getArtifactSheet();
  const phone = new MediaQuery('width < 40rem', false);

  let copied = $state<{ id: string; result: 'yes' | 'failed' } | null>(null);

  function opens(artifact: ObjectiveArtifactRow): boolean {
    return ArtifactsWording.opensInSheet({
      artifacts: [artifact],
      phone: phone.current,
    });
  }

  function desktopOnly(artifact: ObjectiveArtifactRow): boolean {
    return phone.current && !opens(artifact) && artifact.questionId !== null;
  }

  async function copyStudioLink(artifact: ObjectiveArtifactRow): Promise<void> {
    if (artifact.questionId === null) return;
    try {
      await navigator.clipboard.writeText(
        ArtifactsWording.studioLink({
          origin: window.location.origin,
          questionId: artifact.questionId,
        }),
      );
      copied = { id: artifact.id, result: 'yes' };
    } catch {
      copied = { id: artifact.id, result: 'failed' };
    }
  }

  function open(event: MouseEvent, artifact: ObjectiveArtifactRow): void {
    if (
      !phone.current ||
      !sheet.isRendered ||
      artifact.questionId === null ||
      !opens(artifact)
    ) {
      return;
    }
    event.preventDefault();
    sheet.open(
      {
        questionId: artifact.questionId,
        artifactId: artifact.id,
        variantKey: artifact.variantKey,
      },
      event.currentTarget instanceof HTMLElement ? event.currentTarget : null,
    );
  }
</script>

<section
  class="artifacts"
  aria-labelledby="artifacts-title"
  data-part="objective-artifacts"
>
  <h2 id="artifacts-title">
    Artifacts
    {#if heading.count > 0}
      <span class="summary" data-part="artifacts-summary">
        {heading.summary}
      </span>
    {/if}
  </h2>
  {#if artifacts.length === 0}
    <div class="empty">
      <span class="frame" aria-hidden="true"></span>
      <p>
        None yet. When an agent working on this objective’s tickets publishes
        one, it shows here with its comments.
      </p>
    </div>
  {:else}
    <ul class="list">
      {#each artifacts as artifact (artifact.id)}
        <li data-artifact={artifact.id}>
          {#snippet item()}
            <span class="thumb" aria-hidden="true">
              {#if artifact.thumbnailUrl !== null}
                <img
                  src={artifact.thumbnailUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              {/if}
            </span>
            <span class="text">
              <span class="title">{artifact.title}</span>
              <span class="meta" data-part="artifact-meta">
                {artifact.meta}
              </span>
            </span>
            <span class="comments" data-part="artifact-comments">
              <AgentTonePill
                label={artifact.comments}
                tone={artifact.hasOpenComments ? 'warn' : 'ok'}
              />
            </span>
          {/snippet}
          {#if artifact.studioHref !== null && !desktopOnly(artifact)}
            <a
              class="item"
              href={artifact.studioHref}
              onclick={(event) => {
                open(event, artifact);
              }}
            >
              {@render item()}
            </a>
          {:else}
            <div class="item" data-openable="false">
              {@render item()}
            </div>
          {/if}
          {#if desktopOnly(artifact)}
            <div class="wide-only" data-part="artifact-wide-only">
              <p class="hint">{ArtifactsWording.WIDE_ONLY}</p>
              <button
                type="button"
                class="desktop"
                onclick={() => copyStudioLink(artifact)}
              >
                {ArtifactsWording.OPEN_ON_DESKTOP}
              </button>
              {#if copied?.id === artifact.id}
                <p class="hint" role="status">
                  {copied.result === 'yes'
                    ? ArtifactsWording.LINK_COPIED
                    : ArtifactsWording.LINK_NOT_COPIED}
                </p>
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .artifacts {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-4) var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .summary {
    font-family: var(--font-body);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .empty {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .frame {
    flex: none;
    box-sizing: border-box;
    width: 4.5rem;
    height: 3rem;
    border: var(--border-hairline) dashed var(--ink-muted);
    border-radius: var(--radius-control);
  }

  .list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .list li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .item {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: var(--touch-target);
    padding: var(--space-2) 0;
    color: var(--ink);
    text-decoration: none;
  }

  a.item:hover .title {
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
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .meta {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .comments {
    flex: none;
  }

  .wide-only {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding-bottom: var(--space-2);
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
</style>
