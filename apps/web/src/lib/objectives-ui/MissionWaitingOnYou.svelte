<script lang="ts">
  import { AgentWording } from '#lib/agents/agent-wording.ts';
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import type { MissionWaiting } from '#lib/objectives/mission/mission-rows.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';

  let {
    waiting,
    question,
  }: {
    waiting: MissionWaiting[];
    question: OpenQuestion | null;
  } = $props();

  const questionStack = getQuestionStack();
</script>

{#if waiting.length > 0 || question !== null}
  <div class="callout" data-part="waiting-on-you">
    <div class="what">
      <AgentTonePill label="Waiting on you" tone="warn" />
      {#if question !== null}
        <p class="ask">{AgentWording.asking(question.ask)}</p>
      {/if}
      {#if waiting.length > 0}
        <ul class="tickets" aria-label="Tickets waiting on you">
          {#each waiting as ticket (ticket.id)}
            <li>
              <span class="reference">{ticket.reference}</span>
              {ticket.title}
              {#if ticket.reasons.length > 0}
                <ul class="reasons" aria-label="Why {ticket.reference} waits">
                  {#each ticket.reasons as reason, index (index)}
                    <li>{reason}</li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
    {#if question !== null}
      <button
        class="answer"
        type="button"
        onclick={() => {
          questionStack.open({ itemId: question.item.id });
        }}
      >
        Answer
      </button>
    {/if}
  </div>
{/if}

<style>
  .callout {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border: var(--border-hairline) solid var(--warn);
    border-radius: var(--radius-control);
    background: var(--warn-surface);
  }

  .what {
    display: grid;
    flex: 1 1 14rem;
    justify-items: start;
    gap: var(--space-2);
    min-width: 0;
  }

  .ask {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .tickets {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
    color: var(--ink);
  }

  .reasons {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .reference {
    font-family: var(--font-mono);
    color: var(--ink-muted);
  }

  .answer {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }
</style>
