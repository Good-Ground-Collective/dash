import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import type { AgentQuestionRecord } from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';
import type { AgentQuestionCandidate } from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';
import { AskingLine } from '#src/platform/services/asking-line/asking-line.ts';

const closedBecause = {
  answered: 'the agent left needs-input, so it was answered or moved on',
  session_ended: 'the agent’s session ended',
  resumed: 'the agent’s session started responding again',
  session_lost: 'Dash lost the agent’s session',
  dismissed: 'you dismissed it',
} satisfies Record<NeedsYouResolvedReason, string>;

/** Every agent question Needs you raised is a candidate that was raised; what differs is whether it is still waiting and, if not, why it closed. */
export class AgentQuestionCandidates {
  static of(records: readonly AgentQuestionRecord[]): AgentQuestionCandidate[] {
    return records.map(({ item, resolvedReason }) => ({
      source: 'agent_question',
      id: item.id,
      subject:
        AskingLine.of(item.question?.text ?? '') || 'An agent asked for input',
      url: null,
      decidedAt: item.openedAt,
      outcome: 'raised',
      reason: AgentQuestionCandidates.reason({
        open: item.resolvedAt === null,
        resolvedReason,
      }),
      agent:
        item.where === null
          ? null
          : {
              reporterName: item.where.reporterName,
              harness: item.where.harness,
            },
    }));
  }

  private static reason(props: {
    open: boolean;
    resolvedReason: NeedsYouResolvedReason | null;
  }): AgentQuestionCandidate['reason'] {
    if (props.open) {
      return { code: 'open', text: 'Open: the agent is waiting on you' };
    }
    if (props.resolvedReason === null) {
      return {
        code: 'unrecorded',
        text: 'Closed before Dash recorded why',
      };
    }
    return {
      code: props.resolvedReason,
      text: `Closed: ${closedBecause[props.resolvedReason]}`,
    };
  }
}
