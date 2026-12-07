<script lang="ts">
  import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
  import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
  import { AgentSpriteState } from '#lib/agents/agent-sprite-state.ts';
  import { AgentWording } from '#lib/agents/agent-wording.ts';
  import { AgentUsageWording } from '#lib/agents/agent-usage-wording.ts';
  import { SubagentOrder } from '#lib/agents/subagents/subagent-order.ts';
  import { SubagentRollup } from '#lib/agents/subagents/subagent-rollup.ts';
  import { RelativeTime } from '#lib/github-feed/relative-time.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { getQuestionStack } from '#lib/questions/question-stack.ts';
  import AgentActivityText from '#lib/agents-ui/AgentActivityText.svelte';
  import AgentStatePills from '#lib/agents-ui/AgentStatePills.svelte';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import DismissLostAgent from '#lib/agents-ui/DismissLostAgent.svelte';
  import SubagentRow from '#lib/agents-ui/SubagentRow.svelte';
  import AgentSprite from '#lib/sprites-ui/AgentSprite.svelte';

  let {
    session,
    now,
    focused,
  }: { session: AgentSession; now: Date; focused: boolean } = $props();

  const subagentsId = $props.id();
  const needsYou = getNeedsYouSelection();
  const questionStack = getQuestionStack();

  let expanded = $state(false);
  let element: HTMLLIElement | undefined = $state();

  let key = $derived(AgentSessionActivity.key(session));
  let liveness = $derived(AgentSessionActivity.liveness(session));
  let reportedAt = $derived(AgentSessionActivity.lastReportedAt(session));
  let spriteState = $derived(AgentSpriteState.ofSession(session));
  let subagents = $derived(SubagentOrder.oldestFirst(session.subagents));
  let hasSubagents = $derived(session.subagents.length > 0);
  let harness = $derived(AgentWording.harnessLabel(session.harness));
  let kind = $derived(
    hasSubagents
      ? `${harness} · ${SubagentRollup.total(session.subagents)}`
      : harness,
  );
  let openQuestions = $derived(
    AgentSessionActivity.openQuestionsOf(session, needsYou.current.questions),
  );
  let waitingOn = $derived(openQuestions[0] ?? null);
  let stillWorking = $derived(
    AgentSessionActivity.status(session) === 'working',
  );
  let where = $derived(AgentWording.where(session.parent));
  let since = $derived.by(() => {
    void now;
    return RelativeTime.since(reportedAt);
  });

  $effect(() => {
    if (!focused) return;
    expanded = true;
    element?.scrollIntoView({ block: 'center' });
  });
</script>

<li
  class="session"
  bind:this={element}
  data-session-key={key}
  data-liveness={liveness}
  data-waiting={waitingOn === null ? undefined : 'true'}
  aria-current={focused ? 'true' : undefined}
>
  <div class="row">
    {#if hasSubagents}
      <button
        class="toggle"
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? subagentsId : undefined}
        aria-label={`Subagents of ${session.reporterName}`}
        onclick={() => {
          expanded = !expanded;
        }}
      >
        <span class="chevron" aria-hidden="true">›</span>
      </button>
    {:else}
      <span class="toggle" aria-hidden="true"></span>
    {/if}
    <div class="who">
      <AgentSprite
        name={session.reporterName}
        harness={session.harness}
        hue={session.hue}
        state={spriteState}
        animate
      />
      <div class="identity">
        <p class="name">{session.reporterName}</p>
        <p class="kind">{kind}</p>
        {#if hasSubagents}
          <p class="rollup">{SubagentRollup.phrase(session.subagents)}</p>
        {/if}
        {#if session.usage !== null}
          <p class="usage" title={AgentUsageWording.description(session.usage)}>
            {AgentUsageWording.line(session.usage)}
          </p>
        {/if}
      </div>
    </div>
    <div class="state">
      {#if waitingOn !== null}
        <span class="waiting-pills" data-part="waiting-on-you">
          <AgentTonePill label="Waiting on you" tone="warn" />
          {#if liveness !== 'live'}
            <AgentStatePills
              status={AgentSessionActivity.status(session)}
              {liveness}
            />
          {/if}
        </span>
      {:else}
        <AgentStatePills
          status={AgentSessionActivity.status(session)}
          {liveness}
        />
      {/if}
    </div>
    <div class="doing">
      {#if waitingOn !== null}
        <p class="asks">{AgentWording.asking(waitingOn.ask)}</p>
        <p class="sub">
          {AgentWording.askedLine({
            count: openQuestions.reduce(
              (total, open) => total + open.ask.questions.length,
              0,
            ),
            openedAt: waitingOn.item.openedAt,
            now,
          })}
        </p>
        {#if stillWorking}
          <p class="sub">
            {AgentWording.stillWorking(
              SubagentRollup.working(session.subagents),
            )}
          </p>
          <AgentActivityText activity={session.parent} />
        {/if}
      {:else}
        <AgentActivityText activity={session.parent} />
      {/if}
      {#if liveness === 'lost'}
        <DismissLostAgent
          reportedBy={session.reportedBy}
          sessionId={session.sessionId}
        />
      {/if}
    </div>
    <p class="where">{where ?? ''}</p>
    <div class="end">
      {#if waitingOn !== null}
        <button
          class="answer"
          type="button"
          aria-label={`Answer ${session.reporterName}`}
          onclick={() => {
            questionStack.open({ itemId: waitingOn.item.id });
          }}
        >
          Answer
        </button>
      {/if}
      <time class="since" datetime={reportedAt.toISOString()}>{since}</time>
    </div>
  </div>
  {#if hasSubagents && expanded}
    <ul class="subagents" id={subagentsId} aria-label="Subagents">
      {#each subagents as subagent (subagent.agentId)}
        <SubagentRow {subagent} {now} />
      {/each}
    </ul>
  {/if}
</li>

<style>
  .session {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .session[data-waiting='true'],
  .session[data-liveness='stale'] {
    box-shadow: inset var(--space-1) 0 0 var(--warn);
  }

  .session[data-liveness='lost'] {
    box-shadow: inset var(--space-1) 0 0 var(--bad);
  }

  .session[data-waiting='true'] {
    background: var(--faint);
  }

  .session[aria-current='true'] {
    background: var(--faint);
  }

  .row {
    display: grid;
    grid-template-columns:
      var(--touch-target) minmax(11rem, 1.3fr) auto minmax(0, 2.4fr)
      minmax(0, 1.1fr) auto;
    gap: var(--space-2) var(--space-3);
    align-items: start;
    padding: var(--density-row-block) var(--density-row-inline)
      var(--density-row-block) 0;
  }

  .toggle {
    display: grid;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--ink-muted);
    cursor: pointer;
  }

  .chevron {
    font-size: var(--font-size-lg);
  }

  .toggle[aria-expanded='true'] .chevron {
    transform: rotate(90deg);
  }

  .who {
    display: flex;
    gap: var(--space-3);
    align-items: flex-start;
    min-width: 0;
  }

  .identity,
  .doing {
    min-width: 0;
  }

  .name {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .kind,
  .rollup,
  .usage {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .usage {
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }

  .where {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .waiting-pills {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
  }

  .asks {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--ink);
  }

  .sub {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .end {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
  }

  .answer {
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--ink);
    border-radius: var(--radius-control);
    background: var(--ink);
    color: var(--surface);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .since {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
    white-space: nowrap;
  }

  .subagents {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  @media (width < 40rem) {
    .row {
      grid-template-columns: var(--touch-target) minmax(0, 1fr) auto;
    }

    .doing,
    .where {
      grid-column: 2 / -1;
    }

    .end {
      grid-column: 2 / -1;
      justify-content: space-between;
    }

    .where:empty {
      display: none;
    }
  }
</style>
