<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { ChatEnterKey } from '#lib/tasks/chat/chat-enter-key.ts';
  import { ChatAttachments } from '#lib/tasks/chat/chat-attachments.ts';
  import { ChatAttachmentsSvelte } from '#lib/tasks/chat/chat-attachments.svelte.ts';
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
    placeholder,
    imagesAvailable,
  }: {
    chat: TaskChatSvelte;
    placeholder: string;
    imagesAvailable: boolean;
  } = $props();

  const uid = $props.id();
  const messageId = `${uid}-message`;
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
  <div class="auth-field">
    <label for={messageId}>Message</label>
    <textarea
      id={messageId}
      rows="3"
      {placeholder}
      bind:value={text}
      onkeydown={keydown}
      onpaste={paste}></textarea>
  </div>
  {#if imagesAvailable && attachments.picked.length > 0}
    <ul class="previews" aria-label="Attached images" data-part="chat-previews">
      {#each attachments.picked as image (image.key)}
        <li class="preview" data-part="chat-preview">
          <img src={image.previewUrl} alt={image.file.name} />
          <button
            type="button"
            class="remove"
            aria-label={`Remove ${image.file.name}`}
            onclick={() => attachments.remove(image.key)}
          >
            ×
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if attachments.refusal !== null}
    <p class="auth-error" role="alert" data-part="chat-attach-refusal">
      {attachments.refusal}
    </p>
  {/if}
  {#if chat.refusal !== null}
    <p class="auth-error" role="alert">{chat.refusal}</p>
  {/if}
  <div class="actions">
    {#if imagesAvailable}
      <label class="attach" data-part="chat-attach">
        Attach images
        <input
          type="file"
          class="picker"
          accept={ChatAttachments.ACCEPT}
          multiple
          onchange={pick}
        />
      </label>
    {/if}
    <button type="submit" class="auth-button" disabled={blank || sendingImages}>
      Send
    </button>
  </div>
</form>

<style>
  .composer {
    min-width: 0;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .attach {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .attach:focus-within {
    outline: 2px solid var(--ink);
    outline-offset: 2px;
  }

  .picker {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
    overflow: hidden;
  }

  .previews {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .preview {
    position: relative;
    width: 5rem;
    height: 5rem;
  }

  .preview img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .remove {
    position: absolute;
    top: calc(var(--space-1) * -1);
    right: calc(var(--space-1) * -1);
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font-size: var(--font-size-lg);
    cursor: pointer;
  }

  .remove::before {
    content: '';
    position: absolute;
    inset: 0.5rem;
    z-index: -1;
    border-radius: 50%;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
  }
</style>
