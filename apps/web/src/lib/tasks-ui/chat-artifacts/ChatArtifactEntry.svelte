<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { getArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import type { ChatArtifactCard } from '#lib/tasks/chat/chat-artifact-cards.ts';

  /** An artifact the chat's agent published, as a card in the transcript. It opens the artifact in the sheet on a phone, when the artifact is shown by a question and fits the phone, and on its own page otherwise. */
  let { card }: { card: ChatArtifactCard } = $props();

  const sheet = getArtifactSheet();
  const phone = new MediaQuery('width < 40rem', false);

  function open(event: MouseEvent): void {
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

<li class="artifact" data-part="chat-artifact" data-artifact={card.id}>
  <a class="card" href={card.href} onclick={open}>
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

<style>
  .artifact {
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
