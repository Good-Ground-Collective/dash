<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import NeedsYouItemMark from '#lib/needs-you-ui/NeedsYouItemMark.svelte';
  import ContextBody from '#lib/questions-ui/ContextBody.svelte';
  import QuestionBlock from '#lib/questions-ui/QuestionBlock.svelte';

  /** One open question: who asked and where it comes from, the context they wrote, then every question with its options. */
  let {
    question,
    now,
    attachment,
  }: {
    question: OpenQuestion;
    now: Date;
    /** Room for a file the agent or the person attaches. Nothing is drawn when it is not given. */
    attachment?: Snippet;
  } = $props();

  let chips = $derived(QuestionWording.chips(question));
</script>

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

  {#each question.ask.questions as block, index (index)}
    <QuestionBlock question={block} />
  {/each}

  {#if attachment !== undefined}
    <div class="attachment" data-part="question-attachment">
      {@render attachment()}
    </div>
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
