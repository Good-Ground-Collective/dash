<script lang="ts">
  import { StudioDecision } from '#lib/artifacts/studio/dialog/studio-decision.ts';
  import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
  import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionAnswerBar from '#lib/questions-ui/QuestionAnswerBar.svelte';

  /**
   * The question's options as buttons that answer with one press, the recommended one primary. An
   * option picked from a frame shows as pressed. Once the question has closed, or a send failed, it
   * is the usual answer bar.
   */
  let {
    card,
    draft,
    closing,
    onchoose,
    onretry,
    onclose,
  }: {
    card: OpenQuestion;
    draft: QuestionDraft;
    closing: QuestionClosingLine | null;
    /** Answers with the option at `position`. */
    onchoose: (position: number) => void;
    onretry: () => void;
    onclose: () => void;
  } = $props();

  let sending = $derived(draft.sendState === 'sending');
</script>

{#if closing !== null || draft.sendState === 'failed'}
  <QuestionAnswerBar
    agent={QuestionWording.agent(card)}
    {draft}
    {closing}
    onSend={onretry}
    onLater={null}
    onMoveOn={onclose}
    lastCard
  />
{:else}
  <footer class="bar" data-part="studio-decision">
    <div class="options" role="group" aria-label={StudioWording.ANSWER_OPTIONS}>
      {#each StudioDecision.options(card.ask) as option (option.position)}
        <button
          type="button"
          class="option"
          data-part="studio-decision-option"
          data-recommended={option.recommended}
          aria-pressed={draft.picked(0).includes(option.position)}
          disabled={sending}
          onclick={() => onchoose(option.position)}
        >
          <span class="label">{option.label}</span>
          {#if option.description !== null}
            <span class="description">{option.description}</span>
          {/if}
        </button>
      {/each}
    </div>
    <p class="status" role="status">
      {#if sending}{StudioWording.SENDING}{/if}
    </p>
  </footer>
{/if}

<style>
  .bar {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .option {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: var(--touch-target);
    padding: var(--space-2) var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }

  .label {
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .description {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .option[aria-pressed='true'] {
    box-shadow:
      0 0 0 2px var(--surface),
      0 0 0 4px var(--ink);
  }

  .option[data-recommended='true'] {
    background: var(--ink);
    color: var(--surface);
  }

  .option[data-recommended='true'] .description {
    color: inherit;
  }

  .option:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }

  .status {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  .status:empty {
    display: none;
  }
</style>
