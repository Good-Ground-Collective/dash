<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import type { StudioThread } from '#lib/artifacts/studio/studio-threads.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import { QuestionDraftControls } from '#lib/questions/answering/draft/question-draft-controls.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';
  import QuestionBlock from '#lib/questions-ui/QuestionBlock.svelte';
  import QuestionText from '#lib/questions-ui/QuestionText.svelte';
  import StudioNoteField from '#lib/artifacts-ui/studio/StudioNoteField.svelte';
  import StudioThreadList from '#lib/artifacts-ui/studio/StudioThreadList.svelte';

  /**
   * The column at Studio's right edge, where the person answers: the agent's context, the question
   * with its options as large buttons, the comments with a field for a general note, and Later and
   * Send. A pick proposed from a frame fills the buttons in, and on Studio's own page the rail says
   * nothing is sent until Send.
   */
  let {
    card,
    draft,
    closing,
    proposal,
    threads,
    commentsUnreadable,
    posting,
    noteFailed,
    focusedNumber,
    focusTick,
    onselectthread,
    onsee,
    onresolve,
    resolving,
    resolveFailed,
    onpostnote,
    onsend,
    onlater,
    footer,
    inDialog,
    note = $bindable(''),
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    /** How the question ended or was sent, once it no longer needs an answer. */
    closing: QuestionClosingLine | null;
    /** What a frame last proposed that the person has not touched since. */
    proposal: 'pick' | 'note' | null;
    threads: StudioThread[];
    commentsUnreadable: boolean;
    posting: boolean;
    noteFailed: boolean;
    /** The number of the thread a pin was last clicked on, `null` before any. */
    focusedNumber: number | null;
    focusTick: number;
    onselectthread: (thread: StudioThread) => void;
    onsee: (version: number) => void;
    onresolve: (thread: StudioThread) => void;
    resolving: ReadonlySet<string>;
    resolveFailed: ReadonlySet<string>;
    onpostnote: (body: string) => Promise<boolean>;
    onsend: () => void;
    onlater: () => void;
    /** Buttons that answer with one press, in place of the option pickers, Later and Send. */
    footer?: Snippet | undefined;
    /** A dialog shows no line about what a frame proposed. */
    inDialog: boolean;
    /** What is typed in the general note field. */
    note?: string;
  } = $props();

  let agent = $derived(QuestionWording.agent(card));
  let locked = $derived(closing !== null || draft.sendState !== 'idle');

  function onOptionKey(event: KeyboardEvent): void {
    QuestionDraftControls.pickByKey({ event, draft, locked });
  }
</script>

<svelte:window onkeydown={onOptionKey} />

<aside class="rail" aria-label="Answer" data-part="studio-rail">
  <div class="scroll">
    <section class="section">
      <h2>{StudioWording.CONTEXT}</h2>
      <ContextBody source={card.ask.context} plain />
    </section>

    <section class="section" aria-label="Question">
      {#if footer === undefined}
        {#each card.ask.questions as question, index (index)}
          <QuestionBlock
            {question}
            {index}
            {draft}
            {locked}
            struck={closing?.nobodyWaiting === true}
            artifacts={card.ask.artifacts ?? []}
            hideSingleKey
          />
        {/each}
        <div role="status">
          {#if !inDialog && proposal === 'pick'}
            <p class="proposal" data-part="studio-proposal">
              {ArtifactSheetWording.proposedPick(agent)}
            </p>
          {:else if !inDialog && proposal === 'note'}
            <p class="proposal" data-part="studio-proposal">
              {ArtifactSheetWording.proposedNote(agent)}
            </p>
          {/if}
        </div>
      {:else}
        {#each card.ask.questions as question, index (index)}
          <QuestionText
            source={question.question}
            struck={closing?.nobodyWaiting === true}
          />
        {/each}
      {/if}
    </section>

    <section class="section" aria-label="Comments">
      <h2>{StudioWording.commentsHeading(threads.length)}</h2>
      <StudioThreadList
        {threads}
        unreadable={commentsUnreadable}
        {focusedNumber}
        {focusTick}
        onselect={onselectthread}
        {onsee}
        {onresolve}
        {resolving}
        {resolveFailed}
      />
      <StudioNoteField
        {agent}
        {posting}
        failed={noteFailed}
        onpost={onpostnote}
        bind:text={note}
      />
    </section>
  </div>

  {#if footer === undefined}
    <QuestionAnswerBar
      {agent}
      {draft}
      {closing}
      onSend={onsend}
      onLater={onlater}
    />
  {:else}
    {@render footer()}
  {/if}
</aside>

<style>
  .rail {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 24rem;
    min-height: 0;
    border-left: var(--border-divider) solid var(--line-divider);
    background: var(--surface);
  }

  .scroll {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: var(--space-5);
    min-height: 0;
    padding: var(--space-5);
    overflow-y: auto;
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  h2 {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .proposal {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--char-blue-bg);
    color: var(--char-blue-fg);
    font-size: var(--font-size-xs);
  }
</style>
