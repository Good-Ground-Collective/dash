<script lang="ts">
  import { untrack } from 'svelte';
  import '#lib/auth-ui/auth-form.css';
  import { ChatEnterKey } from '#lib/tasks/chat/chat-enter-key.ts';
  import { ChatWaitingWording } from '#lib/tasks/chat/waiting/chat-waiting-wording.ts';

  /**
   * A waiting message as a text box. Enter saves, Ctrl+Enter or Cmd+Enter saves and sends now,
   * Shift+Enter starts a new line, and Escape leaves the message as it was. With no `onsave` the
   * text stays in the box and can't be saved.
   */
  let {
    text,
    onsave,
    oncancel,
  }: {
    text: string;
    onsave:
      ((text: string, options: { sendNow: boolean }) => Promise<void>) | null;
    oncancel: () => void;
  } = $props();

  let draft = $state(untrack(() => text));
  let saving = $state(false);
  const blank = $derived(draft.trim() === '');

  async function save(options: { sendNow: boolean }): Promise<void> {
    if (onsave === null || blank || saving) return;
    saving = true;
    await onsave(draft.trim(), options);
    saving = false;
  }

  function keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
      return;
    }
    const pressed = ChatEnterKey.of(event);
    if (pressed === null) return;
    event.preventDefault();
    void save({ sendNow: pressed === 'now' });
  }

  function focus(box: HTMLTextAreaElement): void {
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
</script>

<div class="editor auth-field" data-part="chat-editor">
  <textarea
    rows="3"
    aria-label={ChatWaitingWording.EDITOR}
    bind:value={draft}
    onkeydown={keydown}
    {@attach focus}></textarea>
  <div class="actions">
    <button type="button" class="auth-button quiet small" onclick={oncancel}>
      {ChatWaitingWording.CANCEL}
    </button>
    <button
      type="button"
      class="auth-button small"
      disabled={onsave === null || blank || saving}
      onclick={() => void save({ sendNow: false })}
    >
      {ChatWaitingWording.SAVE}
    </button>
  </div>
</div>

<style>
  .editor {
    display: grid;
    gap: var(--space-2);
    inline-size: min(32rem, calc(100vw - 6rem));
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
