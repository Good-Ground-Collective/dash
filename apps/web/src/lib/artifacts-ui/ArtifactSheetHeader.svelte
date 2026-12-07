<script lang="ts">
  import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';

  /** Who asked and what: the agent with its repository and ticket chips, the mode badge, the question, and the agent's context. On a desktop screen the context is cut to two lines with More; on a phone it is out of the way until Show context asks for it. */
  let {
    card,
    phone,
    contextOpen,
    ontogglecontext,
  }: {
    card: OpenQuestion;
    phone: boolean;
    /** Whether the whole context is showing. */
    contextOpen: boolean;
    ontogglecontext: () => void;
  } = $props();

  let contextOverflows = $state(false);
  let context = $state<HTMLElement | null>(null);

  let agent = $derived(QuestionWording.agent(card));
  let chips = $derived(
    QuestionWording.chips(card).filter(
      (chip) => chip.key === 'repository' || chip.key === 'ticket',
    ),
  );
  let mode = $derived(ArtifactSheetWording.mode(card.ask));
  let heading = $derived(card.ask.questions[0]?.question ?? '');

  $effect(() => {
    void card.ask.context;
    void contextOpen;
    if (context === null) return;
    contextOverflows = context.scrollHeight > context.clientHeight + 1;
  });
</script>

<div class="scroll">
  <header class="asker" data-part="sheet-header">
    <div class="who">
      <NeedsYouItemMark item={card.item} size={24} />
      <span class="agent">{agent}</span>
      {#each chips as chip (chip.key)}
        <span class="chip" data-part="question-chip" data-kind={chip.key}>
          {chip.label}
        </span>
      {/each}
    </div>
    <span class="mode" data-part="sheet-mode" data-mode={mode.toLowerCase()}>
      {mode}
    </span>
    <p class="question">{heading}</p>
    {#if !phone || contextOpen}
      <div
        class="context"
        class:collapsed={!phone && !contextOpen}
        bind:this={context}
      >
        <ContextBody source={card.ask.context} plain />
      </div>
      {#if !phone && (contextOverflows || contextOpen)}
        <button
          type="button"
          class="more"
          aria-expanded={contextOpen}
          onclick={ontogglecontext}
        >
          {contextOpen ? ArtifactSheetWording.LESS : ArtifactSheetWording.MORE}
        </button>
      {/if}
    {/if}
  </header>
</div>

<style>
  .scroll {
    min-height: 0;
    max-height: 40dvh;
    overflow-y: auto;
  }

  .asker {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
  }

  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    font-size: var(--font-size-xs);
  }

  .agent {
    font-family: var(--font-mono);
    font-weight: var(--font-weight-medium);
  }

  .chip {
    padding: 1px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--faint);
    overflow-wrap: anywhere;
  }

  .chip[data-kind='repository'] {
    font-family: var(--font-mono);
  }

  .mode {
    padding: 2px var(--space-2);
    border: var(--border-hairline) solid transparent;
    border-radius: var(--radius-pill);
    background: var(--mark);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .mode[data-mode='comment'] {
    border-style: dashed;
    border-color: var(--ink-muted);
    background: transparent;
  }

  .question {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    line-height: var(--line-height-tight);
    overflow-wrap: anywhere;
  }

  .context {
    min-width: 0;
    color: var(--ink-muted);
  }

  .context.collapsed {
    max-height: 2lh;
    overflow: hidden;
  }

  .more {
    min-height: var(--touch-target);
    padding: 0 var(--space-2);
    border: 0;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }

  @media (width < 40rem) {
    .scroll {
      max-height: 30dvh;
    }
  }
</style>
