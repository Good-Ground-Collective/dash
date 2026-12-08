<script lang="ts">
  import { onMount } from 'svelte';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';

  /** The form for a comment on a picked element or a selected passage: where it is, the text of the element or the passage in quotes, a field for what the agent should change, and where the comment goes. The element's text comes from the agent's own page, so it is shown as plain text and never as markup. Cancel closes the form; Comment posts, and the form closes once Mission Control has taken the comment. */
  let {
    where,
    snippet,
    subject = 'element',
    agent,
    version,
    posting,
    failed,
    onpost,
    oncancel,
  }: {
    /** What the comment is about, such as “A · Dense table”. */
    where: string;
    /** The picked element's text or the selected passage, empty when an element has none. */
    snippet: string;
    /** What the comment is pinned to, which the line saying where it goes names. */
    subject?: 'element' | 'passage';
    agent: string;
    /** The version the comment is made on. */
    version: number;
    posting: boolean;
    failed: boolean;
    /** Posts the comment. Resolves whether Mission Control took it. */
    onpost: (body: string) => Promise<boolean>;
    oncancel: () => void;
  } = $props();

  const fieldId = $props.id();

  let field = $state<HTMLTextAreaElement | null>(null);
  let text = $state('');

  let ready = $derived(text.trim() !== '' && !posting);

  onMount(() => field?.focus());

  async function post(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    await onpost(text.trim());
  }
</script>

<form class="composer" onsubmit={post} data-part="comment-composer">
  <h2>{ArtifactsWording.commentOn(where)}</h2>
  {#if snippet !== ''}
    <blockquote class="snippet" data-part="comment-snippet">
      “{snippet}”
    </blockquote>
  {/if}
  <label for={fieldId}>{ArtifactsWording.commentPrompt(agent)}</label>
  <textarea
    id={fieldId}
    bind:this={field}
    rows="3"
    maxlength="4000"
    bind:value={text}></textarea>
  <p class="goes">
    {subject === 'passage'
      ? ArtifactsWording.commentGoesPassage({ agent, version })
      : ArtifactsWording.commentGoes({ agent, version })}
  </p>
  {#if failed}
    <p class="failed" role="alert">{ArtifactsWording.COMMENT_FAILED}</p>
  {/if}
  <div class="actions">
    <button type="button" class="cancel" onclick={oncancel}>
      {ArtifactsWording.CANCEL}
    </button>
    <button type="submit" class="post" disabled={!ready}>
      {ArtifactsWording.COMMENT}
    </button>
  </div>
</form>

<style>
  .composer {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  h2 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .snippet {
    display: -webkit-box;
    margin: 0;
    padding: var(--space-1) var(--space-3);
    overflow: hidden;
    border-left: 3px solid var(--warn);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    line-clamp: 3;
    -webkit-line-clamp: 3;
  }

  label {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  textarea {
    min-height: calc(var(--touch-target) * 1.5);
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    resize: none;
  }

  .goes {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .failed {
    color: var(--bad);
    font-size: var(--font-size-xs);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  button {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .cancel {
    background: var(--surface);
    color: var(--ink);
  }

  .post {
    background: var(--ink);
    color: var(--surface);
  }

  .post:disabled {
    border-color: var(--line-divider);
    background: var(--faint);
    color: var(--ink-muted);
    cursor: not-allowed;
  }
</style>
