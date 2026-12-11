import { rm } from 'node:fs/promises';

import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { AnswerOutcome } from '#src/services/answer-waiter/answer-outcome.js';
import { AnswerMapper } from '#src/services/answer-mapper/answer-mapper.js';
import { PermissionAnswerMapper } from '#src/services/permission-router/decision/permission-answer-mapper.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';
import type { PermissionSettlement } from '#src/services/permission-router/permission-settlement.js';
import type { ClosedQuestion } from '#src/services/question-closing/closed-question.js';
import { QuestionClosing } from '#src/services/question-closing/question-closing.js';

const permissionConclusionPropsSchema = z.object({
  pending: z.instanceof(PendingPermissions),
  closing: z.instanceof(QuestionClosing),
});

export type PermissionConclusionProps = z.input<
  typeof permissionConclusionPropsSchema
>;

/** Turns what the wait for Dash found into what to print, withdrawing the ask when the terminal prompt should decide. */
export class PermissionConclusion {
  private readonly pending: PendingPermissions;
  private readonly closing: QuestionClosing;

  constructor(props: PermissionConclusionProps) {
    const valid = permissionConclusionPropsSchema.parse(props);

    this.pending = valid.pending;
    this.closing = valid.closing;
  }

  async conclude(props: {
    fingerprint: string;
    question: AgentQuestion;
    interrupt: AbortSignal | undefined;
    outcome: AnswerOutcome;
    ask: ClosedQuestion;
  }): Promise<PermissionSettlement> {
    const { outcome, ask } = props;

    if (await this.pending.hasRun(ask)) {
      await this.discard(outcome);
      return { output: undefined, withdrawal: undefined };
    }
    if (outcome.status === 'refused') {
      await rm(outcome.file, { force: true });
      return { output: undefined, withdrawal: undefined };
    }
    if (props.interrupt?.aborted === true || outcome.status !== 'answered') {
      const awayOff =
        props.interrupt?.aborted !== true && outcome.status === 'cancelled';
      return {
        output: undefined,
        withdrawal: await this.closing.withdraw({
          ...ask,
          reason: awayOff ? 'away-off' : 'agent',
        }),
      };
    }

    const answer = AnswerMapper.read(props.question.id, outcome);
    await rm(outcome.file, { force: true });
    const output =
      answer.outcome === 'answered'
        ? PermissionAnswerMapper.output(answer)
        : undefined;
    if (output === undefined) {
      return {
        output: undefined,
        withdrawal: await this.closing.withdraw({ ...ask, reason: 'agent' }),
      };
    }
    if (output.hookSpecificOutput.decision.behavior === 'allow') {
      await this.pending.allowedFromDash({
        sessionId: ask.sessionId,
        fingerprint: props.fingerprint,
      });
    }

    return { output, withdrawal: undefined };
  }

  /** An answer that arrived as the tool ran in the terminal is moot, so its file is removed. */
  private async discard(outcome: AnswerOutcome): Promise<void> {
    if ('file' in outcome) {
      await rm(outcome.file, { force: true });
    }
  }
}
