<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import QuestionBlock from '#lib/questions-ui/QuestionBlock.svelte';

  /** One open question: who asked and where it comes from, the context they wrote, what they attached, then every question with its options to answer by tapping or with the keys 1 to 4. */
  let {
    question,
    now,
    draft,
    closing = null,
    attachment,
  }: {
    question: OpenQuestion;
    now: Date;
    draft: QuestionDraft;
    /** How the question ended, once it no longer needs an answer. The options stay as they were, out of reach. */
    closing?: QuestionClosingLine | null;
    /** Room under the context for what the agent attached, told whether the answer can still change. Nothing is drawn when it is not given. */
    attachment?: Snippet<[{ locked: boolean }]> | undefined;
  } = $props();

  const optionKeys = ['1', '2', '3', '4'];

  let chips = $derived(QuestionWording.chips(question));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');

  function keepsKeysForItself(event: KeyboardEvent): boolean {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
      return true;
    return (
      event.target instanceof Element &&
      event.target.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
      ) !== null
    );
  }

  function onOptionKey(event: KeyboardEvent): void {
    if (locked || event.defaultPrevented || keepsKeysForItself(event)) return;
    const position = optionKeys.indexOf(event.key);
    if (position === -1) return;
    draft.pick(draft.keyTarget, position);
    event.preventDefault();
  }
</script>

<svelte:window onkeydown={onOptionKey} />

<article
  class="card"
  aria-label={`Question from ${QuestionWording.agent(question)}`}
>
  <header class="asker">
    <NeedsYouItemMark item={question.item} size={48} />
    <div class="who">
      <p class="name-line">
        <span class="name">{QuestionWording.agent(question)}</span>
        <span class="byline">{QuestionWording.byline({ question, now })}</span>
      </p>
      {#if chips.length > 0}
        <ul class="chips">
          {#each chips as chip (chip.key)}
            <li>
              {#if chip.href === null}
                <span
                  class="link-chip"
                  data-part="question-chip"
                  data-kind={chip.key}
                >
                  {chip.label}
                </span>
              {:else}
                <a
                  class="link-chip"
                  data-part="question-chip"
                  data-kind={chip.key}
                  href={chip.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {chip.label}
                </a>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </header>

  <ContextBody source={question.ask.context} />

  {#if attachment !== undefined}
    <div class="attachment" data-part="question-attachment">
      {@render attachment({ locked })}
    </div>
  {/if}

  {#each question.ask.questions as block, index (index)}
    <QuestionBlock
      question={block}
      {index}
      {draft}
      {locked}
      struck={closing?.nobodyWaiting ?? false}
      artifacts={question.ask.artifacts ?? []}
    />
  {/each}

  {#if closing === null}
    <p class="waiting">{QuestionWording.waiting(question)}</p>
  {/if}
</article>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }

  .asker {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
  }

  .who {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }

  .name-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-2);
  }

  .name {
    font-family: var(--font-display);
    font-size: 0.9375rem;
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .byline {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .attachment {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }

  .waiting {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .link-chip {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding: 1px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-size: var(--font-size-xs);
    color: var(--ink);
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  .link-chip[data-kind='branch'] {
    font-family: var(--font-mono);
  }

  @media (width < 40rem) {
    .link-chip {
      min-height: 2rem;
      padding: 0 var(--space-3);
      font-size: var(--font-size-sm);
    }
  }
</style>
