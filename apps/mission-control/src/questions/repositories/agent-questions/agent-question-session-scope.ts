import { and, eq, isNull, notInArray, or } from 'drizzle-orm';

import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** The open questions of a session that ending it reaches. */
export class AgentQuestionSessionScope {
  /** The session's open questions, leaving out those linked to a Needs you item in `sparing`. A question linked to no item is never spared. */
  static openUnspared(props: {
    principalId: string;
    sessionId: string;
    sparing: readonly string[];
  }): ReturnType<typeof and> {
    return and(
      eq(agentQuestionTable.reportedBy, props.principalId),
      eq(agentQuestionTable.sessionId, props.sessionId),
      eq(agentQuestionTable.status, 'open'),
      props.sparing.length === 0
        ? undefined
        : or(
            isNull(agentQuestionTable.needsYouItemId),
            notInArray(agentQuestionTable.needsYouItemId, [...props.sparing]),
          ),
    );
  }
}
