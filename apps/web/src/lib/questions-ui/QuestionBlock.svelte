<script lang="ts">
  import type { NeedsYouAskQuestion } from '#lib/needs-you/needs-you-ask-contracts.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';

  let { question }: { question: NeedsYouAskQuestion } = $props();

  let preview = $derived(QuestionWording.preview(question));
  let previewOf = $derived(QuestionWording.previewOption(question));
  let hint = $derived(QuestionWording.pickHint(question.multiSelect));
</script>

<section class="question" aria-label={question.header}>
  <p class="heading">
    <span class="chip" data-part="question-chip">{question.header}</span>
    <span class="text">{question.question}</span>
    {#if hint !== null}<span class="hint">{hint}</span>{/if}
  </p>
  <div class="answers" data-preview={preview !== null}>
    <ul class="options">
      {#each question.options as option, index (index)}
        <li
          class="option"
          data-recommended={option.label === question.recommended}
        >
          <span class="key">{index + 1}</span>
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
        </li>
      {/each}
      <li class="other">
        <button type="button" disabled>Other…</button>
      </li>
    </ul>
    {#if preview !== null}
      <pre class="preview" aria-label="Preview of {previewOf}">{preview}</pre>
    {/if}
  </div>
</section>

<style>
  .question {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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

  .text {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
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

  .option {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 3.5rem;
    padding: var(--space-2) var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
  }

  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    color: var(--ink-muted);
  }

  .words {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--font-weight-semibold);
  }

  .badge {
    padding: 0 var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--mark);
    font-size: 0.625rem;
    font-weight: 700;
  }

  .description {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .other button {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) dashed var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    font-weight: var(--font-weight-medium);
    color: var(--ink-muted);
    cursor: not-allowed;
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

  @media (width >= 40rem) {
    .answers[data-preview='true'] {
      grid-template-columns: minmax(0, 1fr) 13.75rem;
    }
  }
</style>
