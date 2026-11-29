import type { HeartbeatPlan } from '#src/services/heartbeat-mapper/heartbeat-plan.js';
import {
  mainAgentKey,
  type SessionState,
} from '#src/services/session-ledger/session-state.js';

/** How a session's deferred harness questions, the ones only the person's next prompt answers, outlive the heartbeats written after them. */
export class PendingPromptQuestions {
  /**
   * A turn end that a deferred question suppresses becomes that question again when later
   * heartbeats, such as a permission request, left the agent in another status, so the person
   * still sees it and the session isn't taken for stalled. The plan is left to be skipped only
   * while that deferred question is still the current one: the agent's status is `question` and
   * its `awaitingAnswer` entry is open. A different question, such as a permission prompt, doesn't
   * count even though its status is also `question`.
   */
  static raiseAgain(plan: HeartbeatPlan, state: SessionState): HeartbeatPlan {
    const key = plan.draft.agentId ?? mainAgentKey;
    const question = state.deferredQuestions[key];
    if (
      plan.condition !== 'unless-awaiting-prompt' ||
      !state.awaitingPrompt.includes(key) ||
      (key in state.awaitingAnswer && state.agents[key] === 'question') ||
      question === undefined
    ) {
      return plan;
    }

    const { summary: _dropped, ...draft } = plan.draft;
    return {
      ...plan,
      draft: { ...draft, status: 'question', question },
      condition: 'always',
      awaitsAnswer: true,
      awaitsPrompt: true,
    };
  }

  /** The agents still awaiting a prompt after this heartbeat: the agent joins when it asks a deferred question and stays through any other heartbeat until a prompt, session start or end, or failed turn clears it. */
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
      ? { ...kept, [key]: plan.draft.question }
      : kept;
  }
}
