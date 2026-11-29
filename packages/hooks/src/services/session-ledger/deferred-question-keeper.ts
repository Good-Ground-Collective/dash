import type { HeartbeatPlan } from '#src/services/heartbeat-mapper/heartbeat-plan.js';
import {
  mainAgentKey,
  type SessionState,
} from '#src/services/session-ledger/session-state.js';

/** How a session's deferred harness questions, the ones only the person's next prompt answers, outlive the heartbeats written after them. */
export class DeferredQuestionKeeper {
  /**
   * A turn end that a deferred question suppresses becomes that question again when later
   * heartbeats, such as a permission request or a blocking question, left the agent on something
   * else, so the person still sees it and the session isn't taken for stalled. The plan is left to
   * be skipped only while the deferred question is still the current one: the agent's status is
   * `question` and its `awaitingAnswer` entry holds the ID of the call that asked it. Any other
   * question, even a blocking one still awaiting its answer, doesn't count. The raised question
   * carries that ID again, so a second turn end finds it current and writes nothing.
   *
   * A plan that sets `raisesDeferredQuestion`, a `resume` session start, is rewritten the same
   * way whether or not the question is current, so the resumed session shows the open question
   * instead of `complete`; the session-start details, such as its model, are kept.
   */
  static raiseAgain(plan: HeartbeatPlan, state: SessionState): HeartbeatPlan {
    const key = plan.draft.agentId ?? mainAgentKey;
    const deferred = state.deferredQuestions[key];
    if (!state.awaitingPrompt.includes(key) || deferred === undefined) {
      return plan;
    }

    const isCurrent =
      state.agents[key] === 'question' &&
      state.awaitingAnswer[key] === deferred.toolUseId;
    const raises =
      plan.raisesDeferredQuestion === true ||
      (plan.condition === 'unless-awaiting-prompt' && !isCurrent);
    if (!raises) {
      return plan;
    }

    const { summary: _dropped, ...draft } = plan.draft;
    return {
      ...plan,
      draft: { ...draft, status: 'question', question: deferred.question },
      toolUseId: deferred.toolUseId,
      condition: 'always',
      awaitsAnswer: true,
      awaitsPrompt: true,
    };
  }

  /** The agents still awaiting a prompt after this heartbeat: the agent joins when it asks a deferred question and stays through any other heartbeat until a prompt, a new session's start, a session end, a failed turn, or the end of the subagent that asked clears it. */
  static awaitingPromptAfter(
    plan: HeartbeatPlan,
    state: SessionState,
    key: string,
  ): string[] {
    const others = state.awaitingPrompt.filter((agent) => agent !== key);
    if (plan.awaitsPrompt) {
      return [...others, key];
    }

    return plan.clearsAwaitingPrompt || !state.awaitingPrompt.includes(key)
      ? others
      : state.awaitingPrompt;
  }

  /** The deferred questions of the agents still awaiting a prompt, with the one this heartbeat asked recorded. */
  static deferredQuestionsAfter(
    plan: HeartbeatPlan,
    state: SessionState,
    awaitingPrompt: string[],
    key: string,
  ): SessionState['deferredQuestions'] {
    const kept = Object.fromEntries(
      Object.entries(state.deferredQuestions).filter(([agent]) =>
        awaitingPrompt.includes(agent),
      ),
    );

    return plan.awaitsPrompt && plan.draft.question !== undefined
      ? {
          ...kept,
          [key]: {
            question: plan.draft.question,
            toolUseId: plan.toolUseId ?? '',
          },
        }
      : kept;
  }
}
