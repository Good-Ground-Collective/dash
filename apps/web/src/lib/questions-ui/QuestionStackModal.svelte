<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { untrack } from 'svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionCard from '#lib/questions-ui/QuestionCard.svelte';

  /** The open questions agents are waiting on, one card each, in a modal over the page and full screen on a phone. */
  let {
    cards,
    startItemId,
    now,
    onClose,
  }: {
    cards: readonly OpenQuestion[];
    startItemId: string | null;
    now: Date;
    onClose: () => void;
  } = $props();

  let currentId = $state<string | null>(
    untrack(
      () =>
        (cards.find((card) => card.item.id === startItemId) ?? cards[0])?.ask
          .questionId ?? null,
    ),
  );
  let total = $derived(cards.length);
  let position = $derived(
    Math.max(
      0,
      cards.findIndex((card) => card.ask.questionId === currentId),
    ),
  );
  let card = $derived(cards[position]);

  function step(direction: 1 | -1): void {
    const next = cards[(position + direction + total) % total];
    if (next !== undefined) currentId = next.ask.questionId;
  }
</script>

{#if card !== undefined}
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
                  <QuestionCard question={card} {now} />
                {/key}
              </div>
              <footer>
                <p class="waiting">{QuestionWording.waiting(card)}</p>
                <button type="button" class="later" disabled>Later</button>
              </footer>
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
    min-height: 0;
    padding: var(--space-4) var(--space-5);
    overflow-y: auto;
  }

  footer {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .waiting {
    flex: 1 1 auto;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .later {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: 0;
    background: none;
    font-weight: var(--font-weight-medium);
    color: var(--ink-muted);
  }

  .later:disabled {
    cursor: not-allowed;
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

    footer {
      padding: var(--space-3) var(--space-4)
        calc(var(--space-3) + env(safe-area-inset-bottom));
    }
  }
</style>
