<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';

  /** The box the owner writes to the agent in. Send clears it at once and the message shows in the chat; a message that is refused comes back into the box with the reason beside it, so nothing typed is lost. */
  let {
    chat,
    placeholder,
  }: {
    chat: TaskChatSvelte;
    placeholder: string;
  } = $props();

  let text = $state('');
  let blank = $derived(text.trim() === '');

  async function send(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const message = text.trim();
    if (message === '') return;
    text = '';
    if (!(await chat.send(message)) && text === '') text = message;
  }
</script>

<form class="composer auth-form" onsubmit={send}>
  <div class="auth-field">
    <label for="chat-message">Message</label>
    <textarea id="chat-message" rows="3" {placeholder} bind:value={text}
    ></textarea>
  </div>
  {#if chat.refusal !== null}
    <p class="auth-error" role="alert">{chat.refusal}</p>
  {/if}
  <div>
    <button type="submit" class="auth-button" disabled={blank}>Send</button>
  </div>
</form>

<style>
  .composer {
    min-width: 0;
  }
</style>
