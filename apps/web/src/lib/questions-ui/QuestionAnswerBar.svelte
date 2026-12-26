<script lang="ts">
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
  import {
    QuestionClosingWording,
    type QuestionClosingLine,
  } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

  /** The bar under a card. It sums up the picks beside Open, Later and Send, then turns into a status line, with a button to move on when the stack gives one, when the question stops needing an answer, or when the send fails and the answer is kept for Retry. */
  let {
    agent,
    draft,
    closing,
    onSend,
    onLater,
    onMoveOn = null,
    lastCard = false,
    onOpen = null,
  }: {
    agent: string;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    onSend: () => void;
    /**
     * Leaves the card for later. `null` where the card stays put, which leaves Later out.
     */
    onLater: (() => void) | null;
    /** Leaves the closed card behind. `null` where the bar is not in the stack, which leaves the line alone. */
    onMoveOn?: (() => void) | null;
    /** Whether no other card remains, so moving on closes the stack. */
    lastCard?: boolean;
    /** Opens the question's artifact in the sheet, given the button that was pressed. `null` while nothing draws the sheet, which leaves Open out. */
    onOpen?: ((trigger: HTMLElement) => void) | null;
  } = $props();

  let sending = $derived(draft.sendState === 'sending');
  let failed = $derived(draft.sendState === 'failed');
</script>

{#if closing !== null}
  <footer class="bar" data-tone={closing.tone}>
    <span class="dot" aria-hidden="true"></span>
    <p class="status" role="status">{closing.line}</p>
    {#if onMoveOn !== null}
      <button
        type="button"
        class="move-on"
        data-part="question-move-on"
        onclick={onMoveOn}
      >
        {lastCard
          ? QuestionClosingWording.CLOSE_STACK
          : QuestionClosingWording.MOVE_ON}
      </button>
    {/if}
  </footer>
{:else if failed}
  <footer class="bar" data-tone="bad">
    <span class="dot" aria-hidden="true"></span>
    <p class="status" role="status">{QuestionAnswerWording.SEND_FAILED}</p>
    <button type="button" class="retry" onclick={onSend}>Retry</button>
    {#if onLater !== null}
      <button type="button" class="later" onclick={onLater}>Later</button>
    {/if}
  </footer>
{:else}
  <footer class="bar">
    <p class="summary" data-part="question-summary">{draft.summary}</p>
    {#if onOpen !== null}
      <button
        type="button"
        class="open"
        data-part="question-open"
        onclick={(event) => onOpen(event.currentTarget)}
      >
        {ArtifactsWording.OPEN}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 17 17 7M8 7h9v9" />
        </svg>
      </button>
    {/if}
    {#if onLater !== null}
      <button type="button" class="later" onclick={onLater}>Later</button>
    {/if}
    <button
      type="button"
      class="send"
      disabled={!draft.complete || sending}
      onclick={onSend}
    >
      {#if sending}
        Sending…
      {:else}
        Send<span class="to">&nbsp;to {agent}</span>
      {/if}
    </button>
  </footer>
{/if}

<style>
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 4.25rem;
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .bar[data-tone='bad'] {
    border-top-color: var(--bad);
  }

  .summary,
  .status {
    flex: 1 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .summary {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .status {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .dot {
    flex: none;
    width: 0.625rem;
    height: 0.625rem;
    border-radius: var(--radius-pill);
    background: var(--ink-muted);
  }

  .bar[data-tone='ok'] .dot {
    background: var(--ok);
  }

  .bar[data-tone='warn'] .dot {
    background: var(--warn);
  }

  .bar[data-tone='bad'] .dot {
    background: var(--bad);
  }

  .open,
  .later,
  .send,
  .retry,
  .move-on {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-control);
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .open {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    border-color: var(--line);
    background: var(--surface);
    color: var(--ink);
  }

  .open svg {
    width: 0.875rem;
    height: 0.875rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
  }

  .retry,
  .move-on {
    border-color: var(--line);
    background: var(--surface);
    color: var(--ink);
    font-weight: var(--font-weight-semibold);
  }

  .send {
    border-color: var(--line);
    background: var(--ink);
    color: var(--surface);
    font-weight: 700;
  }

  .send:disabled {
    border-color: var(--line-divider);
    background: var(--faint);
    color: var(--ink-muted);
    cursor: not-allowed;
  }

  .to {
    display: none;
  }

  @media (width < 40rem) {
    .bar {
      flex-wrap: wrap;
      padding: var(--space-3) var(--space-4)
        calc(var(--space-3) + env(safe-area-inset-bottom));
    }

    .summary {
      flex-basis: 100%;
    }

    .open,
    .later {
      flex: 1 1 0;
      min-height: 3rem;
    }

    .move-on {
      flex: 1 1 100%;
      min-height: 3rem;
    }

    .send {
      flex: 2 1 0;
      min-height: 3rem;
    }

    .to {
      display: inline;
    }
  }
</style>
