<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import type { ChatArtifactCard } from '#lib/tasks/chat/chat-artifact-cards.ts';

  /** What the chat's agent published while the chat ran, as cards. A card opens the artifact in the sheet on a phone, when the artifact is shown by a question and fits the phone, and on its own page otherwise. */
  let { cards }: { cards: readonly ChatArtifactCard[] } = $props();

  const sheet = getArtifactSheet();
  const phone = new MediaQuery('width < 40rem', false);

  function open(event: MouseEvent, card: ChatArtifactCard): void {
    if (
      !phone.current ||
      !sheet.isRendered ||
      card.questionId === null ||
      !ArtifactsWording.opensInSheet({ artifacts: [card], phone: true })
    ) {
      return;
    }
    event.preventDefault();
    sheet.open(
      {
        questionId: card.questionId,
        artifactId: card.id,
        variantKey: card.variantKey,
      },
      event.currentTarget instanceof HTMLElement ? event.currentTarget : null,
    );
  }
</script>

{#if cards.length > 0}
  <ul class="cards" aria-label="Artifacts" data-part="chat-artifacts">
    {#each cards as card (card.id)}
      <li data-artifact={card.id}>
        <a
          class="card"
          href={card.href}
          onclick={(event) => {
            open(event, card);
          }}
        >
          <span class="thumb" aria-hidden="true">
            {#if card.thumbnailUrl !== null}
              <img src={card.thumbnailUrl} alt="" loading="lazy" />
            {/if}
          </span>
          <span class="text">
            <span class="title">{card.title}</span>
            <span class="meta">{card.meta}</span>
          </span>
        </a>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .cards {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    min-width: 0;
  }

  .card {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: var(--touch-target);
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    color: var(--ink);
    text-decoration: none;
  }

  .card:hover .title {
    text-decoration: underline;
  }

  .thumb {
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
</style>
