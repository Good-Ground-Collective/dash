import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';

/** What the agent is told when its question is sent to Dash instead of the terminal. */
export class AskRedirectReason {
  /**
   * Worded for every session that is redirected, so it claims no particular cause. It gives the way
   * out for an agent that cannot call the tool, such as a subagent with a tool list of its own, or
   * one whose tool server has stopped.
   */
  static text(): string {
    const ask = DashToolNames.ASK_HUMAN;
    const answer = DashToolNames.GET_ANSWER;

    return [
      `This session's questions go to Dash, not to the terminal. Ask the same questions with ${ask}.`,
      `It returns straight away with a questionId and does not wait. Start the background wait yourself: run \`dash-hooks await <questionId>\` as a Bash call with run_in_background. Carry on with any work that does not depend on the answer, and when the wait ends, read the reply with ${answer}.`,
      'Do not call AskUserQuestion again.',
      `If ${ask} is missing (look once with ToolSearch) or the call fails, put the question in your reply instead. A subagent's reply goes to the agent that started it.`,
    ].join(' ');
  }
}
