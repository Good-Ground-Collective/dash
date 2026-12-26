<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { QuestionDraftControls } from '#lib/questions/answering/draft/question-draft-controls.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionActions } from '#lib/questions/question-actions.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionActionLinks from '#lib/questions-ui/QuestionActionLinks.svelte';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import QuestionAsker from '#lib/questions-ui/QuestionAsker.svelte';
  import QuestionBlock from '#lib/questions-ui/QuestionBlock.svelte';

  /** One open question: who asked and where it comes from, the context they wrote, what they attached, then every question with its options to answer by tapping or with the keys 1 to 4. */
  let {
    question,
    now,
    draft,
    closing = null,
    attachment,
    keys = true,
  }: {
    question: OpenQuestion;
    now: Date;
    draft: QuestionDraft;
    /** How the question ended, once it no longer needs an answer. The options stay as they were, out of reach. */
    closing?: QuestionClosingLine | null;
    /** Room under the context for what the agent attached, told whether the answer can still change. Nothing is drawn when it is not given. */
    attachment?: Snippet<[{ locked: boolean }]> | undefined;
    /**
     * Whether the keys 1 to 4 pick on this card. Only one card on a page should.
     */
    keys?: boolean;
  } = $props();

  let actions = $derived(QuestionActions.of(question.ask));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');

  function onOptionKey(event: KeyboardEvent): void {
    if (!keys) return;
    QuestionDraftControls.pickByKey({ event, draft, locked });
  }
</script>

<svelte:window onkeydown={onOptionKey} />

<article
  class="card"
  aria-label={`Question from ${QuestionWording.agent(question)}`}
>
  <QuestionAsker {question} {now} />

  <ContextBody source={question.ask.context} />

  {#if attachment !== undefined}
    <div class="attachment" data-part="question-attachment">
      {@render attachment({ locked })}
    </div>
  {/if}

  {#if actions.length > 0}
    <QuestionActionLinks {actions} />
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
</style>
