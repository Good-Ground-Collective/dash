<script lang="ts">
  import type { TranscriptRole } from '#lib/api/tasks/task-chat-contracts.ts';

  /** One line of a chat: what the owner said, what the agent wrote, or a tool the agent ran. A tool line shows its name and folds its input away, and never shows what the tool printed. The agent wrote all of it, so none of it is read as markup. */
  let {
    role,
    text,
    toolName = null,
    pending = false,
  }: {
    role: TranscriptRole;
    text: string;
    toolName?: string | null;
    /** Whether the line is the owner's and still on its way to Mission Control, or the agent's and still being written. */
    pending?: boolean;
  } = $props();
</script>

{#if role === 'tool'}
  <li class="line tool" data-part="chat-tool">
    <details>
      <summary>{toolName ?? 'Tool'}</summary>
      <pre>{text}</pre>
    </details>
  </li>
{:else}
  <li class="line {role}" data-part={`chat-${role}`} data-pending={pending}>
    <p>{text}</p>
  </li>
{/if}

<style>
  .line {
    display: flex;
    min-width: 0;
    list-style: none;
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

  .owner p {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
  }

  .owner[data-pending='true'] p {
    color: var(--ink-muted);
  }

  .agent[data-pending='true'] p {
    color: var(--ink-muted);
  }

  .tool {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  details {
    min-width: 0;
    max-width: 100%;
  }

  summary {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    font-family: var(--font-mono);
    cursor: pointer;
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
