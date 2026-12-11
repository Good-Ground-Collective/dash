<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { onDestroy, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { MediaQuery } from 'svelte/reactivity';
  import type { ArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import {
    ArtifactVariantChoices,
    type ArtifactVariantRef,
  } from '#lib/artifacts/artifact-variant-choices.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { StudioRoutes } from '#lib/artifacts/studio/studio-routes.ts';
  import ArtifactThumbnails from '#lib/artifacts-ui/ArtifactThumbnails.svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionStackStart } from '#lib/questions/question-stack.ts';
  import { QuestionStackStarts } from '#lib/questions/question-stack-starts.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
  import { QuestionClosingWording } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import type { QuestionSender } from '#lib/questions/answering/sending/question-sender.ts';
  import { PermissionClockSvelte } from '#lib/questions/permission/permission-clock.svelte.ts';
  import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
  import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  /** The open questions agents are waiting on, one card each, in a modal over the page and full screen on a phone. */
  let {
    cards,
    deck,
    closings,
    sender,
    sheet,
    opener,
    start,
    now,
    onClose,
  }: {
    cards: readonly OpenQuestion[];
    deck: QuestionDeckSvelte;
    closings: QuestionClosings;
    sender: QuestionSender;
    sheet: ArtifactSheet;
    /** What had focus when the stack opened, which the sheet gives focus back to. */
    opener: HTMLElement | null;
    /** The card to open at, or null for the newest. */
    start: QuestionStackStart | null;
    now: Date;
    onClose: () => void;
  } = $props();

  let currentId = $state<string | null>(
    untrack(
      () =>
        QuestionStackStarts.cardOf({ cards, start })?.ask.questionId ?? null,
    ),
  );
  const phone = new MediaQuery('width < 40rem', false);
  /** Open goes to Studio on a desktop screen, which needs no sheet, and to the sheet on a phone once something draws it. */
  let canOpen = $derived(
    StudioRoutes.opensStudio({ phone: phone.current }) || sheet.isRendered,
  );
  let lastPosition = 0;
  let total = $derived(cards.length);
  let found = $derived(
    cards.findIndex((card) => card.ask.questionId === currentId),
  );
  let position = $derived(
    found === -1 ? Math.min(lastPosition, Math.max(0, total - 1)) : found,
  );
  let card = $derived(cards[position]);
  let draft = $derived(card === undefined ? undefined : deck.draftOf(card));
  let closed = $derived(
    card === undefined ? null : closings.closing(card.ask.questionId),
  );
  const clock = new PermissionClockSvelte();
  let permission = $derived(card?.ask.permission);
  let expired = $derived(
    permission !== undefined &&
      PermissionExpiry.isPast({
        expiresAt: permission.expiresAt,
        now: clock.now,
      }),
  );
  let closing = $derived.by(() => {
    if (card === undefined) return null;
    const agent = QuestionWording.agent(card);
    if (closed !== null) {
      return QuestionClosingWording.of({
        closed: closed.state,
        reason: closed.reason,
        agent,
        permission:
          permission === undefined
            ? undefined
            : { expiresAt: permission.expiresAt, closedAt: closed.closedAt },
      });
    }
    return expired ? QuestionClosingWording.expired(agent) : null;
  });
  let asksPermission = $derived(permission !== undefined);

  $effect(() => {
    if (!asksPermission) return;
    return clock.start();
  });

  $effect.pre(() => {
    lastPosition = position;
    if (card !== undefined && card.ask.questionId !== currentId) {
      currentId = card.ask.questionId;
    }
  });

  $effect.pre(() => {
    deck.pin(currentId);
  });

  onDestroy(() => deck.pin(null));

  function step(direction: 1 | -1): void {
    const next = cards[(position + direction + total) % total];
    if (next !== undefined) currentId = next.ask.questionId;
  }

  function openInStudio(props: {
    card: OpenQuestion;
    variant: ArtifactVariantRef;
  }): void {
    const state: App.PageState = { fromQuestions: true };
    void goto(
      StudioRoutes.href({
        questionId: props.card.ask.questionId,
        artifactId: props.variant.artifactId,
      }),
      { state },
    );
    onClose();
  }

  function openArtifact(props: {
    card: OpenQuestion;
    variant: ArtifactVariantRef | null;
    trigger: HTMLElement;
  }): void {
    const { card, trigger } = props;
    if (props.variant === null) return;
    if (StudioRoutes.opensStudio({ phone: phone.current })) {
      openInStudio({ card, variant: props.variant });
      return;
    }
    sheet.open(
      { questionId: card.ask.questionId, ...props.variant },
      opener ?? trigger,
    );
    onClose();
  }

  function openBestArtifact(props: {
    card: OpenQuestion;
    draft: QuestionDraft;
    trigger: HTMLElement;
  }): void {
    const { card, draft } = props;
    openArtifact({
      card,
      trigger: props.trigger,
      variant: ArtifactVariantChoices.requested({
        ask: card.ask,
        picked: (block) => draft.picked(block),
        phone: phone.current,
      }),
    });
  }

  function later(): void {
    if (total < 2) onClose();
    else step(1);
  }
</script>

{#snippet artifacts(attached: { locked: boolean })}
  {#if card !== undefined && draft !== undefined}
    <ArtifactThumbnails
      ask={card.ask}
      {draft}
      locked={attached.locked}
      phone={phone.current}
      onopen={canOpen
        ? (variant, trigger) => openArtifact({ card, variant, trigger })
        : null}
    />
  {/if}
{/snippet}

{#if card !== undefined && draft !== undefined}
  <Dialog.Root
    open={true}
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <Dialog.Portal>
      <Dialog.Overlay>
        {#snippet child({ props })}<div
            {...props}
            class="scrim"
          ></div>{/snippet}
      </Dialog.Overlay>
      <Dialog.Content>
        {#snippet child({ props })}
          <div {...props} class="modal">
            {#if total > 1}<div class="behind" aria-hidden="true"></div>{/if}
            <section class="sheet">
              <header>
                <Dialog.Title>
                  {#snippet child({ props: titleProps })}<h2 {...titleProps}>
                      Questions
                    </h2>{/snippet}
                </Dialog.Title>
                <button
                  type="button"
                  class="control first"
                  aria-label="Previous question"
                  disabled={total < 2}
                  onclick={() => step(-1)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <span class="counter" aria-live="polite">
                  {position + 1} of {total}
                </span>
                <button
                  type="button"
                  class="control"
                  aria-label="Next question"
                  disabled={total < 2}
                  onclick={() => step(1)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
                <Dialog.Close>
                  {#snippet child({ props: closeProps })}<button
                      {...closeProps}
                      type="button"
                      class="control"
                      aria-label="Close"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>{/snippet}
                </Dialog.Close>
              </header>
              <div class="body">
                {#key card.ask.questionId}
                  {#if asksPermission}
                    <PermissionCard
                      question={card}
                      {now}
                      clock={clock.now}
                      struck={closing?.nobodyWaiting ?? false}
                    />
                  {:else}
                    <QuestionCard
                      question={card}
                      {now}
                      {draft}
                      {closing}
                      attachment={card.ask.artifacts === undefined ||
                      card.ask.artifacts.length === 0
                        ? undefined
                        : artifacts}
                    />
                  {/if}
                {/key}
              </div>
              {#if asksPermission}
                {#key card.ask.questionId}
                  <PermissionAnswerBar
                    {draft}
                    {closing}
                    onSend={() => sender.send({ question: card, draft })}
                    onLater={later}
                    onMoveOn={later}
                    lastCard={total < 2}
                  />
                {/key}
              {:else}
                <QuestionAnswerBar
                  agent={QuestionWording.agent(card)}
                  {draft}
                  {closing}
                  onOpen={canOpen &&
                  ArtifactsWording.opensInSheet({
                    artifacts: card.ask.artifacts ?? [],
                    phone: phone.current,
                  })
                    ? (trigger) => openBestArtifact({ card, draft, trigger })
                    : null}
                  onSend={() => sender.send({ question: card, draft })}
                  onLater={later}
                  onMoveOn={later}
                  lastCard={total < 2}
                />
              {/if}
            </section>
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-scrim);
    background: var(--scrim);
  }

  .modal {
    position: fixed;
    z-index: var(--z-modal);
    top: 1.75rem;
    left: 50%;
    transform: translateX(-50%);
    width: min(42.5rem, calc(100% - 2rem));
    max-height: calc(100dvh - 3.5rem);
    display: flex;
    flex-direction: column;
  }

  .behind {
    position: absolute;
    top: -0.625rem;
    right: var(--space-4);
    left: var(--space-4);
    height: 2.5rem;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-panel);
  }

  .sheet {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--surface);
    box-shadow: var(--shadow-float);
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-3) var(--space-3) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: 700;
  }

  .counter {
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .control {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: pointer;
  }

  .control.first {
    margin-left: auto;
  }

  .control:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .control svg {
    width: 1rem;
    height: 1rem;
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    padding: var(--space-4) var(--space-5);
    overflow-y: auto;
  }

  @media (width < 40rem) {
    .modal {
      inset: 0;
      transform: none;
      width: 100%;
      max-height: none;
      height: 100dvh;
    }

    .behind {
      display: none;
    }

    .sheet {
      flex: 1 1 auto;
      border: 0;
      border-radius: 0;
    }

    header {
      padding: calc(var(--space-2) + env(safe-area-inset-top)) var(--space-1)
        var(--space-2) var(--space-4);
    }

    .body {
      padding: var(--space-4);
    }
  }
</style>
