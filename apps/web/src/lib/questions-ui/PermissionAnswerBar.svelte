<script lang="ts">
  import { tick } from 'svelte';
  import {
    QuestionClosingWording,
    type QuestionClosingLine,
  } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';

  /** The bar under a permission card: Allow once and Deny, where Deny opens an optional note to send as the reason. There is no way to allow more than the one run. Once the card has ended the bar turns into its status line, and the buttons stay out of reach for a moment after the card appears, so a tap meant for the card before cannot answer this one. */
  let {
    draft,
    closing,
    onSend,
    onLater,
    onMoveOn,
    lastCard = false,
    answerable = true,
  }: {
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    onSend: () => void;
    /**
     * `null` where the card stays put, which leaves Later out.
     */
    onLater: (() => void) | null;
    /**
     * `null` where there is no next card to move on to.
     */
    onMoveOn: (() => void) | null;
    /** Whether no other card remains, so moving on closes the stack. */
    lastCard?: boolean;
    /** Whether the viewer may decide the ask. When not, the bar offers no way to answer it. */
    answerable?: boolean;
  } = $props();

  const armDelayMs = 600;
  let armed = $state(false);
  let note = $state<HTMLTextAreaElement>();
  let sending = $derived(draft.sendState === 'sending');
  let failed = $derived(draft.sendState === 'failed');
  let denying = $derived(draft.choice === 'deny');

  $effect(() => {
    const timer = setTimeout(() => {
      armed = true;
    }, armDelayMs);
    return () => clearTimeout(timer);
  });

  function allow(): void {
    draft.decide('allow');
    onSend();
  }

  async function startDenying(): Promise<void> {
    draft.decide('deny');
    await tick();
    note?.focus();
  }
</script>

{#if closing !== null}
  <footer class="bar" data-tone={closing.tone} data-part="permission-bar">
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
{:else if !answerable}
  <footer class="bar" data-part="permission-bar">
    {#if onLater !== null}
      <button type="button" class="plain later" onclick={onLater}>Later</button>
    {/if}
  </footer>
{:else if failed}
  <footer class="bar" data-tone="bad" data-part="permission-bar">
    <span class="dot" aria-hidden="true"></span>
    <p class="status" role="status">{QuestionAnswerWording.SEND_FAILED}</p>
    <button
      type="button"
      class="plain"
      data-part="permission-retry"
      disabled={!armed}
      onclick={onSend}
    >
      Retry
    </button>
    {#if onLater !== null}
      <button type="button" class="plain" onclick={onLater}>Later</button>
    {/if}
  </footer>
{:else if denying}
  <footer class="bar" data-part="permission-bar">
    <label class="note">
      <span class="note-label">{PermissionWording.NOTE_LABEL}</span>
      <textarea
        bind:this={note}
        rows="2"
        maxlength={PermissionWording.NOTE_LIMIT}
        value={draft.note}
        disabled={sending}
        oninput={(event) => draft.typeNote(event.currentTarget.value)}
      ></textarea>
    </label>
    <button
      type="button"
      class="plain"
      disabled={sending}
      onclick={() => draft.decide(null)}
    >
      {PermissionWording.BACK}
    </button>
    <button
      type="button"
      class="deny"
      data-part="permission-send-denial"
      disabled={!armed || sending}
      onclick={onSend}
    >
      {sending ? 'Sending…' : PermissionWording.SEND_DENIAL}
    </button>
  </footer>
{:else}
  <footer class="bar" data-part="permission-bar">
    {#if onLater !== null}
      <button type="button" class="plain later" onclick={onLater}>Later</button>
    {/if}
    <button
      type="button"
      class="deny"
      data-part="permission-deny"
      disabled={!armed || sending}
      onclick={() => void startDenying()}
    >
      {PermissionWording.DENY}
    </button>
    <button
      type="button"
      class="allow"
      data-part="permission-allow"
      disabled={!armed || sending}
      onclick={allow}
    >
      {sending ? 'Sending…' : PermissionWording.ALLOW}
    </button>
  </footer>
{/if}

<style>
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    min-height: 4.25rem;
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .bar[data-tone='bad'] {
    border-top-color: var(--bad);
  }

  .bar[data-tone] {
    justify-content: flex-start;
  }

  .status {
    flex: 1 1 8rem;
    min-width: 0;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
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

  .note {
    flex: 1 1 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .note-label {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  textarea {
    width: 100%;
    min-height: 3.5rem;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    resize: vertical;
  }

  .plain,
  .allow,
  .deny,
  .move-on {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .later {
    margin-right: auto;
    border-color: transparent;
    background: none;
    color: var(--ink-muted);
  }

  .allow {
    background: var(--ink);
    color: var(--surface);
    font-weight: 700;
  }

  button:disabled {
    border-color: var(--line-divider);
    background: var(--faint);
    color: var(--ink-muted);
    cursor: not-allowed;
  }

  @media (width < 40rem) {
    .bar {
      flex-wrap: wrap;
      padding: var(--space-3) var(--space-4)
        calc(var(--space-3) + env(safe-area-inset-bottom));
    }

    .plain,
    .allow,
    .deny,
    .move-on {
      flex: 1 1 0;
      min-height: 3rem;
    }

    .later {
      flex: 0 1 auto;
      order: 3;
      margin-right: 0;
    }

    .allow {
      flex: 2 1 0;
    }

    .move-on {
      flex-basis: 100%;
    }
  }
</style>
