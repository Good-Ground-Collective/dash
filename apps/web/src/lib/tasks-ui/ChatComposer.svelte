<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { ChatEnterKey } from '#lib/tasks/chat/chat-enter-key.ts';
  import { ChatAttachments } from '#lib/tasks/chat/chat-attachments.ts';
  import { ChatAttachmentsSvelte } from '#lib/tasks/chat/chat-attachments.svelte.ts';
  import { ChatWording } from '#lib/tasks/chat/stream/chat-wording.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import ChatImagePreviews from '#lib/tasks-ui/ChatImagePreviews.svelte';
  import type { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

  /**
   * The box the owner writes to the agent in. Send clears it at once and the message shows in the
   * chat; a message that is refused comes back into the box with the reason beside it, above
   * anything written since, so nothing typed is lost. A message sent with the button or Enter is
   * read after the agent's current step; one sent with Ctrl+Enter or Cmd+Enter is read now, and
   * Shift+Enter starts a new line. When Mission
   * Control can take images, up to 4 can be picked or pasted, each shown as a preview that can be
   * taken off, and they go with the message; Send waits while images are on their way, so none goes
   * twice. If Mission Control stops taking images, a message goes as text alone and the picked
   * images are left where they are.
   */
  let {
    chat,
    imagesAvailable,
  }: {
    chat: TaskChatSvelte;
    imagesAvailable: boolean;
  } = $props();

  const attachments = new ChatAttachmentsSvelte();
  let text = $state('');
  let blank = $derived(text.trim() === '');
  let sendingImages = $state(false);

  $effect(() => () => attachments.clear());

  function pick(event: Event & { currentTarget: HTMLInputElement }): void {
    attachments.add(Array.from(event.currentTarget.files ?? []));
    event.currentTarget.value = '';
  }

  function paste(event: ClipboardEvent): void {
    if (!imagesAvailable) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length === 0) return;
    if (!event.clipboardData?.getData('text/plain')) event.preventDefault();
    attachments.add(files);
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void send({ sendNow: false });
  }

  function keydown(event: KeyboardEvent): void {
    const pressed = ChatEnterKey.of(event);
    if (pressed === null) return;
    event.preventDefault();
    void send({ sendNow: pressed === 'now' });
  }

  async function send({ sendNow }: { sendNow: boolean }): Promise<void> {
    const message = text.trim();
    if (message === '' || sendingImages) return;
    text = '';
    const images = imagesAvailable ? attachments.picked : [];
    sendingImages = images.length > 0;
    const sent = await chat.send(
      message,
      images.map(({ file }) => file),
      { sendNow },
    );
    sendingImages = false;
    if (sent) attachments.removeSent(images);
    else text = text.trim() === '' ? message : `${message}\n${text}`;
  }
</script>

<form class="composer auth-form" onsubmit={submit}>
  {#if attachments.refusal !== null}
    <p class="auth-error" role="alert" data-part="chat-attach-refusal">
      {attachments.refusal}
    </p>
  {/if}
  {#if chat.refusal !== null}
    <p class="auth-error" role="alert">{chat.refusal}</p>
  {/if}
  <div class="box" data-part="chat-box">
    <textarea
      rows="2"
      aria-label={ChatWording.MESSAGE}
      placeholder={ChatWording.MESSAGE}
      bind:value={text}
      onfocus={() => chat.commandList.boxFocused()}
      onkeydown={keydown}
      onpaste={paste}></textarea>
    {#if imagesAvailable && attachments.picked.length > 0}
      <ChatImagePreviews {attachments} />
    {/if}
    <div class="actions">
      {#if imagesAvailable}
        <label class="attach" data-part="chat-attach">
          <SolidIcon name="add" />
          {ChatWording.IMAGE}
          <input
            type="file"
            class="picker"
            aria-label={ChatWording.ATTACH_IMAGES}
            accept={ChatAttachments.ACCEPT}
            multiple
            onchange={pick}
          />
        </label>
      {/if}
      <button
        type="submit"
        class="send"
        aria-label={ChatWording.SEND}
        disabled={blank || sendingImages}
      >
        <SolidIcon name="send" />
      </button>
    </div>
  </div>
</form>

<style>
  .composer {
    gap: var(--space-2);
    min-width: 0;
  }

  .box {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    background: var(--bg);
  }

  .box:focus-within {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  textarea {
    width: 100%;
    min-height: calc(var(--touch-target) + var(--space-3));
    padding: var(--space-1) var(--space-2);
    border: 0;
    outline: none;
    background: none;
    color: var(--ink);
    font: inherit;
    resize: vertical;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .attach {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .attach:focus-within {
    outline: 2px solid var(--focus-ring);
    outline-offset: -2px;
  }

  .picker {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
  }

  .send {
    display: inline-grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    margin-inline-start: auto;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--bg);
    cursor: pointer;
  }

  .send:disabled {
    opacity: 0.4;
    cursor: default;
  }
</style>
