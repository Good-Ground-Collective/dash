<script lang="ts">
  import type { TranscriptRole } from '#lib/api/tasks/task-chat-contracts.ts';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';
  import ChatOwnerMessage from '#lib/tasks-ui/ChatOwnerMessage.svelte';
  import { ChatWording } from '#lib/tasks/chat/stream/chat-wording.ts';
  import type { WaitingMessageChanges } from '#lib/tasks/chat/waiting/chat-waiting-messages.svelte.ts';

  /**
   * One line of a chat: what a person said, what the agent wrote, or a tool the agent ran. A tool
   * line shows its name and folds its input away, and never shows what the tool printed. The
   * agent's text is read as Markdown into components, so no markup it writes reaches the page.
   */
  let {
    role,
    text,
    toolName = null,
    imageUrls = [],
    pending = false,
    author = null,
    waiting = false,
    changes = null,
    refusal = null,
  }: {
    role: TranscriptRole;
    text: string;
    toolName?: string | null;
    /** Where the images this line carries are drawn from, one per attachment. A message may hold the same image more than once, so two entries can share an address. */
    imageUrls?: readonly string[];
    /** Whether the line is the owner's and still on its way to Mission Control, or the agent's and still being written. */
    pending?: boolean;
    /** The name of the person who wrote an `owner` line, when it was someone other than the one reading. */
    author?: string | null;
    /** Whether the agent has yet to take this owner line in. */
    waiting?: boolean;
    /** What the reader can do with their own line while it waits, `null` when nothing. */
    changes?: WaitingMessageChanges | null;
    /** Why the reader's last change to this waiting line was not made, or `null`. */
    refusal?: string | null;
  } = $props();
</script>

{#if role === 'tool'}
  <li class="line tool" data-part="chat-tool">
    <details>
      <summary>
        <SolidIcon name="disclosure" />
        <span class="tool-name">{toolName ?? ChatWording.UNNAMED_TOOL}</span>
      </summary>
      <pre>{text}</pre>
    </details>
  </li>
{:else}
  <li
    class="line {role}"
    class:theirs={author !== null}
    data-part={`chat-${role}`}
    data-pending={pending}
    data-state={waiting ? 'waiting' : null}
  >
    <div class="body">
      {#if author !== null}
        <span class="author" data-part="chat-author">{author}</span>
      {/if}
      {#if imageUrls.length > 0}
        <ul class="images" aria-label="Attached images" data-part="chat-images">
          {#each imageUrls as url, index (index)}
            <li><img src={url} alt="Attached to this message" /></li>
          {/each}
        </ul>
      {/if}
      {#if role === 'agent'}
        <div class="said">
          <ContextBody source={text} plain linked />
        </div>
      {:else if role === 'owner'}
        <ChatOwnerMessage {text} {pending} {waiting} {changes} {refusal} />
      {:else}
        <p>{text}</p>
      {/if}
    </div>
  </li>
{/if}

<style>
  .line {
    display: flex;
    min-width: 0;
    list-style: none;
  }

  .body {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    max-width: 100%;
  }

  .owner .body {
    justify-items: end;
    max-width: 85%;
  }

  .owner .body:has(:global([data-part='chat-editor'])) {
    flex: 1;
    max-width: 100%;
  }

  .images {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .images img {
    display: block;
    width: 6rem;
    height: 6rem;
    object-fit: cover;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  p {
    margin: 0;
    max-width: 100%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .owner {
    justify-content: flex-end;
  }

  .owner.theirs {
    justify-content: flex-start;
  }

  .theirs .body {
    justify-items: start;
  }

  .theirs .images {
    justify-content: flex-start;
  }

  .author {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .agent,
  .tool {
    padding-inline-start: var(--chat-indent, 0);
  }

  .said :global(.context) {
    font-size: var(--font-size-md);
  }

  .agent[data-pending='true'] .said {
    color: var(--ink-muted);
  }

  .tool {
    margin-block-start: calc(var(--space-2) * -1);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  details {
    flex: 1;
    min-width: 0;
    max-width: 100%;
  }

  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch-target);
    border-block-start: var(--border-divider) dashed var(--line);
    font-family: var(--font-mono);
    list-style: none;
    cursor: pointer;
  }

  summary::-webkit-details-marker {
    display: none;
  }

  summary :global(svg) {
    width: 0.625rem;
    height: 0.625rem;
  }

  details[open] summary :global(svg) {
    transform: rotate(90deg);
  }

  .tool-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  pre {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    max-height: 16rem;
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--surface);
    font-family: var(--font-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
