<script lang="ts">
  import type {
    ObjectiveDetail,
    WorkGroup,
  } from '#lib/objectives/objective-detail.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';

  let { detail }: { detail: ObjectiveDetail } = $props();

  const questionStack = getQuestionStack();

  let expanded = $state<Record<string, boolean>>({});

  const listed = (group: WorkGroup) =>
    expanded[group.key] === true
      ? [...group.visible, ...group.collapsed]
      : group.visible;
</script>

<section class="work" aria-labelledby="work-title" data-part="objective-work">
  <header class="title-row">
    <h2 id="work-title">Work</h2>
  </header>
  {#if detail.waiting.length > 0}
    <section class="group" aria-labelledby="work-waiting" data-group="waiting">
      <h3 id="work-waiting">
        <span class="mark waiting" aria-hidden="true"></span>
        Waiting on you
        <span class="count">{detail.waiting.length}</span>
      </h3>
      <ul class="tickets">
        {#each detail.waiting as item (item.questionId)}
          <li class="ask" data-question={item.questionId}>
            <span class="what">
              <span class="question">{item.question}</span>
              <span class="from">
                {item.agent} ·
                <a href={item.ticketUrl} target="_blank" rel="noreferrer">
                  {item.ticketLabel}
                </a>
              </span>
            </span>
            {#if item.needsYouItemId !== null}
              {@const itemId = item.needsYouItemId}
              <button
                type="button"
                class="answer"
                onclick={() => {
                  questionStack.open(itemId);
                }}
              >
                Answer
              </button>
            {:else}
              <a class="answer" href={`/questions/${item.questionId}`}>
                Answer
              </a>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
  {#each detail.groups as group (group.key)}
    <section
      class="group"
      aria-labelledby={`work-${group.key}`}
      data-group={group.key}
    >
      <h3 id={`work-${group.key}`}>
        <span class="mark {group.key}" aria-hidden="true"></span>
        {group.title}
        <span class="count">{group.count}</span>
      </h3>
      <ul class="tickets">
        {#each listed(group) as ticket (ticket.id)}
          <li class="ticket" data-ticket={ticket.id}>
            <a href={ticket.href} target="_blank" rel="noreferrer">
              {ticket.title}
            </a>
            <span class="state">{ticket.stateLabel}</span>
          </li>
        {/each}
      </ul>
      {#if group.collapsed.length > 0}
        <button
          type="button"
          class="more"
          aria-expanded={expanded[group.key] === true}
          onclick={() => {
            expanded[group.key] = expanded[group.key] !== true;
          }}
        >
          {expanded[group.key] === true
            ? 'Show fewer'
            : `Show ${String(group.collapsed.length)} more`}
        </button>
      {/if}
    </section>
  {:else}
    <p class="empty">No tickets yet.</p>
  {/each}
  {#if detail.hiddenCount > 0}
    <a class="rest" href={detail.href} target="_blank" rel="noreferrer">
      {detail.hiddenCount} more on {detail.source.tracker}
    </a>
  {/if}
</section>

<style>
  .work {
    min-width: 0;
    overflow: hidden;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .title-row {
    padding: var(--space-4) var(--space-5);
    border-bottom: var(--border-divider) solid var(--line-divider);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .group {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) var(--space-5);
  }

  .group + .group {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  h3 {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .count {
    font-weight: var(--font-weight-regular);
    color: var(--ink-muted);
  }

  .mark {
    flex: none;
    box-sizing: border-box;
    width: 0.625rem;
    height: 0.625rem;
    border: var(--border-hairline) solid var(--ink-muted);
    border-radius: var(--radius-pill);
  }

  .mark.done {
    border-color: var(--ok);
    background: var(--ok);
  }

  .mark.review {
    border-color: var(--warn);
    background: var(--warn);
  }

  .mark.doing {
    background: var(--ink-muted);
  }

  .mark.waiting {
    border-color: var(--warn);
    background: var(--warn);
  }

  .ask {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) 0;
  }

  .what {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
    font-size: var(--font-size-sm);
  }

  .question {
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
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

  .answer {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font: inherit;
    font-weight: var(--font-weight-semibold);
    text-decoration: none;
    cursor: pointer;
  }

  .tickets {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .ticket {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
    font-size: var(--font-size-sm);
  }

  .ticket a {
    display: flex;
    align-items: center;
    min-width: 0;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
    color: var(--ink);
    text-decoration: none;
  }

  .ticket a:hover,
  .rest:hover {
    text-decoration: underline;
  }

  .state {
    flex: none;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .more {
    justify-self: start;
    min-height: var(--touch-target);
    padding: 0;
    border: 0;
    background: transparent;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
    text-decoration: underline;
    cursor: pointer;
  }

  .rest {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    padding: 0 var(--space-5);
    border-top: var(--border-divider) solid var(--line-divider);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
    text-decoration: none;
  }

  .empty {
    padding: var(--space-4) var(--space-5);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }
</style>
