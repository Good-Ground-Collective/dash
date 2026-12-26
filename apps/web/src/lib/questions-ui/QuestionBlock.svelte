<script lang="ts">
  import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
  import type {
    NeedsYouAskArtifact,
    NeedsYouAskQuestion,
  } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import { QuestionDraftControls } from '#lib/questions/answering/draft/question-draft-controls.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionText from '#lib/questions-ui/QuestionText.svelte';

  /**
   * One question of an ask: its options to pick from, “Something else…” for free text, and the
   * preview of the option picked. An option that stands for a variant of one of the ask's artifacts
   * shows the variant's key.
   */
  let {
    question,
    index,
    draft,
    locked,
    struck,
    artifacts = [],
    hideSingleKey = false,
  }: {
    question: NeedsYouAskQuestion;
    /** Where the question sits in the ask, which the draft keeps its answer under. */
    index: number;
    draft: QuestionDraft;
    /** Whether the answer can no longer change: a send is on its way or the question has closed. */
    locked: boolean;
    /** Whether nobody is waiting on the question any more. */
    struck: boolean;
    artifacts?: readonly NeedsYouAskArtifact[];
    /** Whether an option of an artifact with one variant leaves out the variant's key, as Studio reviews it directly. A card keeps the key. */
    hideSingleKey?: boolean;
  } = $props();

  const keyedOptions = 4;

  let picked = $derived(draft.picked(index));
  let otherOpen = $derived(draft.otherOpen(index));
  let preview = $derived(
    otherOpen && !question.multiSelect
      ? null
      : QuestionWording.preview(question, picked),
  );
  let previewOf = $derived(QuestionWording.previewOption(question, picked));
  let hint = $derived(QuestionWording.pickHint(question.multiSelect));
  let quick = $derived(QuestionWording.isYesNo(question));
  let field = $state<HTMLTextAreaElement>();
  let fieldId = $props.id();

  function toggleOther(): Promise<void> {
    return QuestionDraftControls.toggleOther({
      draft,
      block: index,
      field: () => field,
    });
  }
</script>

<section
  class="question"
  aria-label={question.header}
  onfocusin={() => draft.focus(index)}
  onfocusout={(event) => QuestionDraftControls.leaveFocus({ event, draft })}
>
  <p class="heading">
    <span class="chip" data-part="question-chip">{question.header}</span>
    {#if hint !== null}<span class="hint">{hint}</span>{/if}
  </p>
  <QuestionText source={question.question} {struck} />
  <div class="answers" data-preview={preview !== null}>
    <ul class="options" data-multi={question.multiSelect} data-quick={quick}>
      {#each question.options as option, optionIndex (optionIndex)}
        {@const keyed = { option, artifacts }}
        {@const variantKey = hideSingleKey
          ? ArtifactsWording.comparedOptionKey(keyed)
          : ArtifactsWording.optionKey(keyed)}
        <li
          class="option"
          data-recommended={option.label === question.recommended}
        >
          <button
            type="button"
            class="pick"
            data-part="question-option"
            aria-pressed={picked.includes(optionIndex)}
            disabled={locked}
            onclick={() => draft.pick(index, optionIndex)}
          >
            {#if optionIndex < keyedOptions}
              <span class="key">{optionIndex + 1}</span>
            {/if}
            {#if variantKey !== null}
              <span class="variant-key" data-part="option-variant-key">
                {variantKey}
              </span>
            {/if}
            <span class="words">
              <span class="label">
                {option.label}
                {#if option.label === question.recommended}
                  <span class="badge">Recommended</span>
                {/if}
              </span>
              {#if option.description !== undefined}
                <span class="description">{option.description}</span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
      <li class="other">
        <button
          type="button"
          aria-pressed={otherOpen}
          disabled={locked}
          onclick={toggleOther}
        >
          {QuestionWording.SOMETHING_ELSE}
        </button>
      </li>
    </ul>
    {#if preview !== null}
      <pre class="preview" aria-label="Preview of {previewOf}">{preview}</pre>
    {/if}
  </div>
  {#if otherOpen}
    <div class="free-text" data-part="question-other">
      <label for={fieldId}>{QuestionWording.SOMETHING_ELSE_FIELD}</label>
      <textarea
        id={fieldId}
        bind:this={field}
        rows="3"
        maxlength="4000"
        disabled={locked}
        value={draft.otherText(index)}
        oninput={(event) => draft.typeOther(index, event.currentTarget.value)}
      ></textarea>
    </div>
  {/if}
</section>

<style>
  .question {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .chip {
    padding: 1px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-2xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hint {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .answers {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-3);
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .options[data-multi='true'] {
    flex-flow: row wrap;
  }

  .options[data-quick='true'] {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .option,
  .other {
    display: flex;
    min-width: 0;
  }

  .options:not([data-multi='true']) .option,
  .options:not([data-multi='true']) .other,
  .options[data-quick='true'] .other {
    grid-column: 1 / -1;
  }

  .options[data-quick='true'] .option {
    grid-column: auto;
  }

  .pick,
  .other button {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: 3.5rem;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .pick:hover:not(:disabled) {
    border-color: var(--ink-muted);
  }

  .option[data-recommended='true'] .pick[aria-pressed='false'] {
    border-color: var(--ink-muted);
    box-shadow:
      inset 0 0 0 1px var(--ink-muted),
      0 0 0 3px var(--mark);
  }

  .pick[aria-pressed='true'] {
    border-color: var(--ink);
    background: var(--faint);
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  .options[data-multi='true'] .pick {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    font-weight: var(--font-weight-medium);
  }

  .options[data-multi='true'] .pick[aria-pressed='true'] {
    background: var(--ink);
    color: var(--surface);
    box-shadow: none;
  }

  .options[data-quick='true'] .pick {
    justify-content: center;
    font-size: var(--font-size-xl);
    font-weight: 700;
  }

  .pick:disabled,
  .other button:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    opacity: 0.7;
  }

  .variant-key {
    flex: none;
    min-width: 1.5rem;
    padding: 0 var(--space-1);
    border: var(--border-hairline) solid currentcolor;
    border-radius: var(--radius-control);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    font-weight: 700;
    text-align: center;
  }

  .words {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .options[data-multi='true'] .words,
  .options[data-quick='true'] .words {
    flex: 0 1 auto;
  }

  .label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--font-weight-semibold);
  }

  .options[data-multi='true'] .label {
    font-weight: inherit;
  }

  .badge {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--mark);
    color: var(--ink);
    font-size: 0.625rem;
    font-weight: 700;
  }

  .description {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-regular);
    opacity: 0.75;
  }

  .other button {
    justify-content: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border-style: dashed;
    font-weight: var(--font-weight-medium);
  }

  .other button[aria-pressed='true'] {
    border-style: solid;
    border-color: var(--ink);
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  .preview {
    min-width: 0;
    margin: 0;
    padding: var(--space-3);
    overflow: auto;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    line-height: 1.55;
    white-space: pre;
  }

  .free-text {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .free-text:focus-within {
    box-shadow: inset 0 0 0 1px var(--ink);
  }

  .free-text label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .free-text textarea {
    min-height: calc(var(--touch-target) * 1.5);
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

  @media (width >= 40rem) {
    .answers[data-preview='true'] {
      grid-template-columns: minmax(0, 1fr) 13.75rem;
    }
  }
</style>
