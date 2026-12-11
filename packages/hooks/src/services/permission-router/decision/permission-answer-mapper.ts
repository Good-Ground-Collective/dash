import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';

import { PermissionLabels } from '#src/services/permission-router/question/permission-labels.js';
import type { PermissionRequestOutput } from '#src/services/permission-router/decision/permission-request-output.js';

type Decision = PermissionRequestOutput['hookSpecificOutput']['decision'];

/** Turns the answer Dash wrote to a permission ask into what the hook prints. */
export class PermissionAnswerMapper {
  static readonly DEFAULT_DENY_MESSAGE = 'Denied from Dash.';

  /** The decision, or `undefined` when the answer allows nothing and the terminal prompt should decide. */
  static output(
    answer: AgentAnswer['payload'],
  ): PermissionRequestOutput | undefined {
    const decision = PermissionAnswerMapper.decision(answer);

    return decision === undefined
      ? undefined
      : {
          hookSpecificOutput: { hookEventName: 'PermissionRequest', decision },
        };
  }

  private static decision(
    answer: AgentAnswer['payload'],
  ): Decision | undefined {
    if (answer.decision !== undefined) {
      return answer.decision.behavior === 'allow'
        ? { behavior: 'allow' }
        : PermissionAnswerMapper.deny(answer.decision.note);
    }

    return PermissionAnswerMapper.fromAnswers(answer.answers);
  }

  /** An older relay strips `decision` and leaves "Allow once" or "Deny" selected, with the note as `other`. Anything else, such as a note alone, an unknown label or both labels, allows nothing. */
  private static fromAnswers(
    answers: AgentAnswer['payload']['answers'],
  ): Decision | undefined {
    const [entry, ...rest] = answers;
    const [label, ...more] = entry?.selected ?? [];

    if (entry === undefined || rest.length > 0 || more.length > 0) {
      return undefined;
    }
    if (label === PermissionLabels.DENY) {
      return PermissionAnswerMapper.deny(entry.other);
    }

    return label === PermissionLabels.ALLOW && entry.other === undefined
      ? { behavior: 'allow' }
      : undefined;
  }

  private static deny(note: string | undefined): Decision {
    return {
      behavior: 'deny',
      message: note ?? PermissionAnswerMapper.DEFAULT_DENY_MESSAGE,
    };
  }
}
