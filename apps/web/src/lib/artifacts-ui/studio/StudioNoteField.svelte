<script lang="ts">
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';

  /** A field for a general note to the agent, pinned to no element. It goes to the agent when it is posted, with no Send to press: the line under the field says so, and says when it did not go. */
  let {
    agent,
    posting,
    failed,
    onpost,
    text = $bindable(''),
  }: {
    agent: string;
    posting: boolean;
    failed: boolean;
    /** Posts the note. Resolves whether it was taken, which is when the field empties unless the person kept typing while it was posting. */
    onpost: (body: string) => Promise<boolean>;
    /** What is typed, for a host that sends it with an answer. */
    text?: string;
  } = $props();

  const fieldId = $props.id();

  let sent = $state(false);

  let ready = $derived(text.trim() !== '' && !posting);

  async function post(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    sent = false;
    const submitted = text;
    if (await onpost(submitted.trim())) {
      if (text === submitted) text = '';
      sent = true;
    }
  }
</script>

<form class="note" onsubmit={post} data-part="studio-note">
  <label for={fieldId}>{StudioWording.notePlaceholder(agent)}</label>
  <textarea
    id={fieldId}
    rows="2"
    maxlength="4000"
    bind:value={text}
    oninput={() => (sent = false)}></textarea>
  <div class="actions">
    <p class="line" role="status">
      {#if sent}
        {StudioWording.noteSent(agent)}
      {/if}
    </p>
    <button type="submit" disabled={!ready}>
      {StudioWording.POST_NOTE}
    </button>
  </div>
  {#if failed}
    <p class="failed" role="alert">{StudioWording.NOTE_FAILED}</p>
  {/if}
</form>

<style>
  .note {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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

  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .line {
    flex: 1 1 auto;
    color: var(--ok);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  button {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  button:disabled {
    border-color: var(--line-divider);
    background: var(--faint);
    color: var(--ink-muted);
    cursor: not-allowed;
  }

  .failed {
    color: var(--bad);
    font-size: var(--font-size-xs);
  }
</style>
