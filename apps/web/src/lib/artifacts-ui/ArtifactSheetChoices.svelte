<script lang="ts">
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import { QuestionDraftControls } from '#lib/questions/answering/draft/question-draft-controls.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

  /** Dash's own answer controls under the live artifact: each question's options as buttons, with “Other…” for a free-text reply. An option that stands for a variant reads “Choose A”. The keys 1 to 4 pick for the question holding focus, as on the card, unless focus is in a text field. */
  let {
    ask,
    draft,
    locked,
    onchange,
  }: {
    ask: NeedsYouAsk;
    draft: QuestionDraft;
    /** Whether the answer can no longer change: a send is on its way or the question has closed. */
    locked: boolean;
    /** Called when the person themselves picks or types, so a line about what the artifact proposed can go. */
    onchange: () => void;
  } = $props();

  const optionKeys = ['1', '2', '3', '4'];
  const idPrefix = $props.id();

  let fields = $state<Record<number, HTMLTextAreaElement | undefined>>({});

  function onOptionKey(event: KeyboardEvent): void {
    if (QuestionDraftControls.pickByKey({ event, draft, locked })) onchange();
  }

  function pick(block: number, option: number): void {
    draft.pick(block, option);
    onchange();
  }

  async function toggleOther(block: number): Promise<void> {
    onchange();
    await QuestionDraftControls.toggleOther({
      draft,
      block,
      field: () => fields[block],
    });
  }
</script>

<svelte:window onkeydown={onOptionKey} />

<div class="choices" data-part="sheet-choices">
  {#each ask.questions as question, block (block)}
    {@const replyOnly = question.options.length === 0}
    {@const otherLabel = replyOnly
      ? `${ArtifactSheetWording.REPLY}…`
      : ArtifactSheetWording.OTHER}
    <section
      class="block"
      aria-label={question.header}
      onfocusin={() => draft.focus(block)}
      onfocusout={(event) => QuestionDraftControls.leaveFocus({ event, draft })}
    >
      {#if ask.questions.length > 1}
        <p class="prompt">{question.question}</p>
      {/if}
      <ul class="picks">
        {#each question.options as option, position (position)}
          {@const variantKey = ArtifactsWording.comparedOptionKey({
            option,
            artifacts: ask.artifacts ?? [],
          })}
          <li>
            <button
              type="button"
              class="pick"
              data-part="sheet-pick"
              aria-pressed={draft.picked(block).includes(position)}
              disabled={locked}
              title={option.label}
              onclick={() => pick(block, position)}
            >
              {#if position < optionKeys.length}
                <span class="key" aria-hidden="true">{position + 1}</span>
              {/if}
              <span class="words">
                {ArtifactSheetWording.pick({
                  label: option.label,
                  variantKey,
                })}
              </span>
            </button>
          </li>
        {/each}
        <li>
          <button
            type="button"
            class="pick other"
            data-part="sheet-pick"
            aria-pressed={draft.otherOpen(block)}
            disabled={locked}
            onclick={() => toggleOther(block)}
          >
            {otherLabel}
          </button>
        </li>
      </ul>
      {#if draft.otherOpen(block)}
        {@const fieldId = `${idPrefix}-${block}`}
        <div class="free-text" data-part="question-other">
          <label for={fieldId}>{otherLabel.replace('…', '')}</label>
          <textarea
            id={fieldId}
            bind:this={fields[block]}
            rows="2"
            maxlength="4000"
            disabled={locked}
            value={draft.otherText(block)}
            oninput={(event) => {
              draft.typeOther(block, event.currentTarget.value);
              onchange();
            }}></textarea>
        </div>
      {/if}
    </section>
  {/each}
</div>

<style>
  .choices {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .prompt {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .picks {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .picks li {
    display: flex;
    min-width: 0;
  }

  .pick {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .pick:hover:not(:disabled) {
    border-color: var(--ink-muted);
  }

  .pick[aria-pressed='true'] {
    border-color: var(--ink);
    background: var(--faint);
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  .pick:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .other {
    border-style: dashed;
  }

  .other[aria-pressed='true'] {
    border-style: solid;
  }

  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    opacity: 0.7;
  }

  .words {
    overflow-wrap: anywhere;
  }

  .free-text {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .free-text:focus-within {
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  .free-text label {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .free-text textarea {
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    line-height: 1.45;
    resize: none;
  }

  .free-text textarea:focus-visible {
    outline: none;
  }
</style>
