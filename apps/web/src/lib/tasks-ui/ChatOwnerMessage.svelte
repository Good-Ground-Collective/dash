<script lang="ts">
  import { onMount } from 'svelte';
  import ChatMessageEditor from '#lib/tasks-ui/ChatMessageEditor.svelte';
  import { ChatEnterKey } from '#lib/tasks/chat/chat-enter-key.ts';
  import type { WaitingMessageChanges } from '#lib/tasks/chat/waiting/chat-waiting-messages.svelte.ts';
  import { ChatWaitingWording } from '#lib/tasks/chat/waiting/chat-waiting-wording.ts';

  /**
   * What a person said, in its bubble. While it waits for the agent the bubble is dashed, and its
   * author can send it now, by button or Ctrl+Enter on the bubble, or edit it in place. An edit
   * left open stays open when the message is delivered or the chat ends, so nothing typed is lost;
   * after the chat ends it can't be saved.
   */
  let {
    text,
    pending,
    waiting,
    changes,
    refusal,
  }: {
    text: string;
    pending: boolean;
    waiting: boolean;
    changes: WaitingMessageChanges | null;
    refusal: string | null;
  } = $props();

  let editing = $state(false);
  let keys = $state(ChatWaitingWording.sendNowKeys(''));
  const offered = $derived(waiting && !editing ? changes : null);

  onMount(() => {
    keys = ChatWaitingWording.sendNowKeys(navigator.platform);
  });

  async function save(
    draft: string,
    options: { sendNow: boolean },
  ): Promise<void> {
    if (await changes?.save(draft, options)) editing = false;
  }

  function sendableByKeys(bubble: HTMLElement): () => void {
    const listen = (event: KeyboardEvent): void => {
      if (ChatEnterKey.of(event) !== 'now') return;
      event.preventDefault();
      void offered?.sendNow();
    };
    bubble.tabIndex = 0;
    bubble.addEventListener('keydown', listen);
    return () => {
      bubble.removeAttribute('tabindex');
      bubble.removeEventListener('keydown', listen);
    };
  }
</script>

{#if editing}
  <ChatMessageEditor
    {text}
    onsave={changes === null ? null : save}
    oncancel={() => (editing = false)}
  />
{:else}
  <div
    class="message"
    class:pending
    class:waiting
    role={offered === null ? undefined : 'group'}
    aria-label={offered === null ? undefined : ChatWaitingWording.BUBBLE}
    data-part="chat-bubble"
    {@attach offered !== null && sendableByKeys}
  >
    <p>{text}</p>
    {#if offered !== null}
      <div class="controls" data-part="chat-waiting-controls">
        <button
          type="button"
          aria-label={ChatWaitingWording.SEND_NOW}
          onclick={() => void offered.sendNow()}
        >
          {keys}
        </button>
        <button type="button" onclick={() => (editing = true)}>
          {ChatWaitingWording.EDIT}
        </button>
      </div>
    {/if}
  </div>
{/if}
{#if refusal !== null}
  <p class="refusal" role="alert" data-part="chat-edit-refusal">{refusal}</p>
{/if}

<style>
  .message {
    display: grid;
    justify-items: end;
    min-width: 0;
    max-width: 100%;
    border-radius: var(--radius-panel);
  }

  p {
    margin: 0;
    max-width: 100%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .message p {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
  }

  .message.waiting p {
    border-style: dashed;
    border-color: var(--ink-muted);
  }

  .message.pending p {
    color: var(--ink-muted);
  }

  .message:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }

  .controls {
    display: flex;
    gap: var(--space-2);
  }

  button {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--ink-muted);
    font: inherit;
    font-size: var(--font-size-sm);
    cursor: pointer;
  }

  button:hover {
    color: var(--ink);
  }

  .refusal {
    font-size: var(--font-size-sm);
    color: var(--bad);
  }
</style>
