import { z } from 'zod';

import type { AgentReportIntake } from '#src/agent-reports/services/agent-report-intake/agent-report-intake.ts';
import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { ArtifactIntakeResult } from '#src/artifacts/services/artifact-intake/artifact-intake-result.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { QuestionDecisions } from '#src/memory/services/question-decisions/question-decisions.ts';
import type { ArtifactIntake } from '#src/artifacts/services/artifact-intake/artifact-intake.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { MissionNoteIntake } from '#src/memory/services/mission-note-intake/mission-note-intake.ts';
import type {
  MailboxAnswer,
  MailboxArtifact,
  MailboxItem,
  MailboxQuestion,
  MailboxResult,
} from '#src/questions/contracts/mailbox-batch.ts';
import { mailboxQuestionSchema } from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import { MailboxContentMissingError } from '#src/questions/errors.ts';
import type { AgentQuestionClosingRepository } from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import {
  StoredTerminalAnswerDecisions,
  type TerminalAnswerDecisions,
} from '#src/questions/services/agent-question-ingest/terminal-answer-decisions.ts';
import type { QuestionAnnouncements } from '#src/questions/services/question-announcements/question-announcements.ts';
import type { QuestionArtifactGate } from '#src/questions/services/question-artifact-gate/question-artifact-gate.ts';

const publishingAgentQuestionIngestPropsSchema = z.object({
  intake: z.custom<AgentQuestionIntakeRepository>(),
  closing: z.custom<AgentQuestionClosingRepository>(),
  announcements: z.custom<QuestionAnnouncements>(),
  artifactIntake: z.custom<ArtifactIntake>(),
  artifactGate: z.custom<QuestionArtifactGate>(),
  notes: z.custom<MissionNoteIntake>(),
  reports: z.custom<AgentReportIntake>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  decisions: z.custom<QuestionDecisions>(),
});

export interface AgentQuestionIngest {
  /** Takes in each valid envelope and answers one result per envelope, in order. The caller check applies to the whole batch. Throws `MailboxContentMissingError` before anything is stored when an `agent.artifact` names content the caller has not uploaded, and when a question names an artifact that has not arrived, which stops the batch there: what came before is stored and comes back as a duplicate when the batch is sent again. Artifacts are taken in before the other envelopes, so a question may name an artifact sent in the same batch. A mission note is handed to `MissionNoteIntake` and an `agent.report` to `AgentReportIntake`, which answer them as those describe. A question already stored is a duplicate and announces nothing, except that a held question the first try left unfinished, still without its Needs you item, is tied to its artifacts and reconsidered again. A question that names artifacts is held back from the person until all of them are accepted, and is withdrawn if one is rejected. An `agent.answer` closes the caller's open question and is `created`; an `answered` one for a question withdrawn by its agent (see `AgentQuestionWithdrawal.byAgent`) answers it after all and is `created` once, and the owner's choices are kept as decisions as `QuestionDecisions` says. For any other question already closed it is a `duplicate`, and for one that does not exist or is another principal's it is `invalid`, the same either way. */
  ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    items: MailboxItem[];
  }): Promise<MailboxResult[]>;
}

/** Closes a question the agent reports ended in the terminal and settles the item that asked it, takes in the artifacts and questions an agent reports, and announces each once it has committed. A question reuses the item a heartbeat opened or a lost-session item gives way to it, as `QuestionAnnouncements` describes. */
export class PublishingAgentQuestionIngest implements AgentQuestionIngest {
  private readonly intake: AgentQuestionIntakeRepository;
  private readonly closing: AgentQuestionClosingRepository;
  private readonly announcements: QuestionAnnouncements;
  private readonly artifactIntake: ArtifactIntake;
  private readonly artifactGate: QuestionArtifactGate;
  private readonly notes: MissionNoteIntake;
  private readonly reports: AgentReportIntake;
  private readonly terminalDecisions: TerminalAnswerDecisions;

  constructor(props: z.input<typeof publishingAgentQuestionIngestPropsSchema>) {
    const parsed = publishingAgentQuestionIngestPropsSchema.parse(props);
    this.intake = parsed.intake;
    this.closing = parsed.closing;
    this.announcements = parsed.announcements;
    this.artifactIntake = parsed.artifactIntake;
    this.artifactGate = parsed.artifactGate;
    this.notes = parsed.notes;
    this.reports = parsed.reports;
    this.terminalDecisions = new StoredTerminalAnswerDecisions({
      principals: parsed.principals,
      decisions: parsed.decisions,
    });
  }

  async ingest(props: {
    caller: AgentCaller;
    reporterName: string;
    items: MailboxItem[];
  }): Promise<MailboxResult[]> {
    AgentReporterGuard.check(props);
    const { principalId, workspaceId } = props.caller;

    const missing = await this.artifactIntake.missingContent({
      workspaceId,
      principalId,
      messages: props.items.flatMap((item) =>
        item.valid && item.kind === 'artifact' ? [item.message] : [],
      ),
    });
    if (missing.length > 0) {
      throw new MailboxContentMissingError({
        hashes: missing,
        artifactIds: [],
      });
    }

    const results: MailboxResult[] = [];
    const artifactsFirst = [...props.items.keys()].sort(
      (left, right) =>
        PublishingAgentQuestionIngest.rank(props.items[left]) -
        PublishingAgentQuestionIngest.rank(props.items[right]),
    );
    for (const index of artifactsFirst) {
      const item = props.items[index];
      if (item !== undefined) {
        results[index] = await this.handle({
          caller: props.caller,
          reporterName: props.reporterName,
          item,
        });
      }
    }
    return results;
  }

  private async handle(props: {
    caller: AgentCaller;
    reporterName: string;
    item: MailboxItem;
  }): Promise<MailboxResult> {
    const { item } = props;
    const { principalId, workspaceId } = props.caller;
    if (!item.valid) {
      return { outcome: 'invalid', reason: item.reason, issues: item.issues };
    }
    if (item.kind === 'artifact') {
      return PublishingAgentQuestionIngest.artifactResult(
        await this.artifactIntake.take({
          principalId,
          workspaceId,
          message: item.message,
        }),
        item.message,
      );
    }
    if (item.kind === 'note') {
      return this.notes.take({
        caller: props.caller,
        reporterName: props.reporterName,
        message: item.message,
      });
    }
    if (item.kind === 'report') {
      return this.reports.take({
        caller: props.caller,
        reporterName: props.reporterName,
        message: item.message,
      });
    }
    return item.kind === 'question'
      ? this.store({ principalId, workspaceId, message: item.message })
      : this.close({ principalId, workspaceId, message: item.message });
  }

  private async close(props: {
    principalId: string;
    workspaceId: string;
    message: MailboxAnswer;
  }): Promise<MailboxResult> {
    const { questionId } = props.message.payload;
    const closed = await this.closing.closeFromTerminal({
      principalId: props.principalId,
      workspaceId: props.workspaceId,
      answer: props.message,
    });

    if (closed.kind === 'not_found') {
      return { outcome: 'invalid', reason: 'unknown-question', issues: [] };
    }
    if (closed.kind === 'already_closed') {
      return { outcome: 'duplicate', questionId };
    }

    await this.announcements.closed({
      principalId: props.principalId,
      question: closed.question,
      item: closed.item,
      outcome: props.message.payload.outcome,
      answeredIn: 'terminal',
      reason:
        props.message.payload.outcome === 'withdrawn'
          ? (props.message.payload.reason ?? null)
          : null,
    });
    if (props.message.payload.outcome === 'answered') {
      await this.terminalDecisions.keep({
        principalId: props.principalId,
        question: closed.question,
        answer: props.message,
      });
    }
    return { outcome: 'created', questionId };
  }

  private async store(props: {
    principalId: string;
    workspaceId: string;
    message: MailboxQuestion;
  }): Promise<MailboxResult> {
    const { principalId, message } = props;
    const checked = await this.artifactGate.check(props);
    if (checked.kind === 'missing') {
      throw new MailboxContentMissingError({
        hashes: [],
        artifactIds: checked.artifactIds,
      });
    }
    if (checked.kind === 'invalid') {
      return {
        outcome: 'invalid',
        reason: 'malformed',
        issues: checked.issues,
      };
    }

    const hold = checked.kind === 'checked';
    const taken = await this.intake.intake({
      principalId,
      workspaceId: props.workspaceId,
      message,
      hold,
    });
    if (taken.kind === 'held_by_other_principal') {
      return { outcome: 'invalid', reason: 'id-in-use', issues: [] };
    }
    if (taken.kind === 'existing') {
      await this.recoverHeld({
        principalId,
        workspaceId: props.workspaceId,
        question: taken.question,
      });
      return { outcome: 'duplicate', questionId: taken.question.id };
    }

    if (hold) {
      await this.settleHeld(props);
    } else {
      await this.announcements.opened({
        principalId,
        item: taken.item,
        resolved: taken.resolved,
      });
    }
    return { outcome: 'created', questionId: taken.question.id };
  }

  /** Finishes a held question a first try left without its Needs you item, from the message stored when it was first taken in. A retry under the same id may list other artifacts, and only the stored ones belong to the question, so they are checked again and the retry's are never linked. */
  private async recoverHeld(props: {
    principalId: string;
    workspaceId: string;
    question: AgentQuestionRecord;
  }): Promise<void> {
    const { principalId, workspaceId, question } = props;
    if (question.status !== 'open' || question.needsYouItemId !== null) {
      return;
    }
    const stored = mailboxQuestionSchema.safeParse(question.message);
    if (!stored.success) {
      return;
    }
    const checked = await this.artifactGate.check({
      workspaceId,
      principalId,
      message: stored.data,
    });
    if (checked.kind === 'checked') {
      await this.settleHeld({
        principalId,
        workspaceId,
        message: stored.data,
      });
    }
  }

  /** Ties a held question to its artifacts and puts it in front of the person or withdraws it, as far as the artifacts allow. Safe to repeat: it finishes what a first try left half done. */
  private async settleHeld(props: {
    principalId: string;
    workspaceId: string;
    message: MailboxQuestion;
  }): Promise<void> {
    const { principalId, message } = props;
    await this.artifactGate.attach({
      workspaceId: props.workspaceId,
      principalId,
      questionId: message.id,
      message,
    });
    await this.artifactGate.reconsider({
      principalId,
      questionId: message.id,
      verdict: null,
    });
  }

  private static rank(item: MailboxItem | undefined): number {
    return item?.valid === true && item.kind === 'artifact' ? 0 : 1;
  }

  private static artifactResult(
    taken: ArtifactIntakeResult,
    message: MailboxArtifact,
  ): MailboxResult {
    if (taken.kind === 'id-in-use') {
      return {
        outcome: 'invalid',
        reason: 'id-in-use',
        issues: [{ path: 'payload.artifactId', message: taken.message }],
      };
    }
    return {
      outcome: taken.kind === 'recorded' ? 'created' : 'duplicate',
      artifactId: message.payload.artifactId,
      version: taken.version,
      status: taken.status,
    };
  }
}
