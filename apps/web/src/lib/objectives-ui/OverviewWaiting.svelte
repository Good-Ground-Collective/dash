<script lang="ts">
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import type { ObjectiveWaitingRow } from '#lib/objectives/objective-activity-rows.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';

  let { waiting }: { waiting: ObjectiveWaitingRow[] } = $props();

  const questionStack = getQuestionStack();
</script>

<section aria-labelledby="overview-waiting" data-part="overview-waiting">
  <h2 id="overview-waiting">Waiting on you</h2>
  <ul>
    {#each waiting as item (item.questionId)}
      <li data-question={item.questionId}>
        <p class="question">{item.question}</p>
        <p class="from">
          {item.agent} ·
          <a href={item.ticketUrl} target="_blank" rel="noreferrer">
            {item.ticketLabel}
          </a>
        </p>
        <div class="actions">
          <AgentTonePill label="Question" tone="warn" />
          <button
            type="button"
            onclick={() => {
              questionStack.open({ questionId: item.questionId });
            }}
          >
            Answer
          </button>
        </div>
      </li>
    {/each}
  </ul>
</section>

<style>
  section {
    min-width: 0;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    padding: var(--space-3) var(--space-4);
    border-bottom: var(--border-divider) solid var(--line-divider);
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  ul {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-4);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .question {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .from {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-1);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  .from a {
    display: inline-flex;
    align-items: center;
    min-height: var(--touch-target);
    color: inherit;
  }

  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  button {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }
</style>
