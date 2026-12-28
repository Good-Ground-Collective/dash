import { z } from 'zod';

import type { NeedsYouArtifactAttention } from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import type { AgentItemFinder } from '#src/agents/repositories/needs-you-items/needs-you-item-lookup.ts';
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { MailboxQuestion } from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { PrincipalHeldQuestions } from '#src/questions/services/question-artifact-gate/principal-held-questions.ts';
import type { QuestionAnnouncements } from '#src/questions/services/question-announcements/question-announcements.ts';

const publishingQuestionArtifactGatePropsSchema = z.object({
  artifacts: z.custom<Artifacts>(),
  questions:
    z.custom<
      Pick<AgentQuestionRepository, 'findForPrincipal' | 'closeUnanswered'>
    >(),
  intake: z.custom<Pick<AgentQuestionIntakeRepository, 'release'>>(),
  items: z.custom<Pick<AgentItemFinder, 'findAgentItem'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  announcements: z.custom<QuestionAnnouncements>(),
  cards: z.custom<Pick<NeedsYouArtifactAttention, 'close'>>(),
});

/** What the gate found in the artifacts a question names. */
export type QuestionArtifactCheck =
  | { kind: 'clear' }
  | { kind: 'checked' }
  | { kind: 'missing'; artifactIds: string[] }
  | { kind: 'invalid'; issues: { path: string; message: string }[] };

export interface QuestionArtifactGate {
  /** Whether the artifacts a question names can go with it. Each must be the caller's and made in the question's session, and may be attached to other questions as well, and each option variant must be one the artifact's newest version has. An artifact that has not arrived is `missing`, which is retryable, and one that can never fit is `invalid`. A question that names no artifacts is `clear`. */
  check(props: {
    principalId: string;
    message: MailboxQuestion;
  }): Promise<QuestionArtifactCheck>;
  /** Ties the artifacts the question names to it, and closes the quiet Needs you card of each one tied, since a question shows it now. A question that did not get every one of them, because one is not the principal's, is withdrawn and never put in front of the person. */
  attach(props: {
    principalId: string;
    questionId: string;
    message: MailboxQuestion;
  }): Promise<void>;
  /** Decides where a question with artifacts goes next, once something about its artifacts is known. A question the person does not see yet is withdrawn when an artifact's newest version is rejected, kept back while one is still being checked, and put in front of the person, announced as a new Needs you item, once every newest version is accepted. A question the person already sees is announced again, in place, when `verdict` is a newly accepted version. */
  reconsider(props: {
    principalId: string;
    questionId: string;
    verdict: 'accepted' | 'rejected' | null;
  }): Promise<void>;
}

/** Keeps a question from the person until the artifacts it is about are fit to show, and closes it when they are not. */
export class PublishingQuestionArtifactGate
  implements QuestionArtifactGate, ArtifactVerdicts
{
  private readonly artifacts: Artifacts;
  private readonly questions: Pick<
    AgentQuestionRepository,
    'findForPrincipal' | 'closeUnanswered'
  >;
  private readonly intake: Pick<AgentQuestionIntakeRepository, 'release'>;
  private readonly items: Pick<AgentItemFinder, 'findAgentItem'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly announcements: QuestionAnnouncements;
  private readonly cards: Pick<NeedsYouArtifactAttention, 'close'>;
  private readonly held: PrincipalHeldQuestions;

  constructor(
    props: z.input<typeof publishingQuestionArtifactGatePropsSchema>,
  ) {
    const parsed = publishingQuestionArtifactGatePropsSchema.parse(props);
    this.artifacts = parsed.artifacts;
    this.questions = parsed.questions;
    this.intake = parsed.intake;
    this.items = parsed.items;
    this.principals = parsed.principals;
    this.announcements = parsed.announcements;
    this.cards = parsed.cards;
    this.held = new PrincipalHeldQuestions(parsed);
  }

  async check(props: {
    principalId: string;
    message: MailboxQuestion;
  }): Promise<QuestionArtifactCheck> {
    const { principalId, message } = props;
    const { payload } = message;
    if (payload.artifacts === undefined) {
      return { kind: 'clear' };
    }

    const issues: { path: string; message: string }[] = [];
    const missing: string[] = [];
    for (const [index, { artifactId }] of payload.artifacts.entries()) {
      const path = `payload.artifacts.${index}.artifactId`;
      const own = await this.artifacts.findForPrincipal({
        principalId,
        artifactId,
      });
      if (own === null) {
        const elsewhere = await this.artifacts.find({ artifactId });
        if (elsewhere === null) {
          missing.push(artifactId);
        } else {
          issues.push({ path, message: 'Not an artifact this key made.' });
        }
      } else if (own.sessionId !== payload.sessionId) {
        issues.push({ path, message: 'Made in another session.' });
      }
    }
    if (issues.length === 0) {
      issues.push(...(await this.variantIssues(props)));
    }

    if (issues.length > 0) {
      return { kind: 'invalid', issues };
    }
    return missing.length > 0
      ? { kind: 'missing', artifactIds: missing }
      : { kind: 'checked' };
  }

  async attach(props: {
    principalId: string;
    questionId: string;
    message: MailboxQuestion;
  }): Promise<void> {
    const named = (props.message.payload.artifacts ?? []).map(
      ({ artifactId }) => artifactId,
    );
    const linked = await this.artifacts.linkQuestion({
      principalId: props.principalId,
      questionId: props.questionId,
      artifactIds: named,
    });
    const workspaceId = await this.held.workspaceOf(props.principalId);
    if (workspaceId === null) {
      return;
    }
    await this.cards.close({ artifactIds: linked, workspaceId });
    if (named.some((artifactId) => !linked.includes(artifactId))) {
      await this.withdraw({
        principalId: props.principalId,
        questionId: props.questionId,
      });
    }
  }

  async reconsider(props: {
    principalId: string;
    questionId: string;
    verdict: 'accepted' | 'rejected' | null;
  }): Promise<void> {
    const { principalId, questionId } = props;
    const question = await this.held.find({ principalId, questionId });
    if (question === null || question.status !== 'open') {
      return;
    }
    if (question.needsYouItemId !== null) {
      if (props.verdict === 'accepted') {
        await this.announceInPlace({ principalId, question });
      }
      return;
    }

    const linked = await this.artifacts.forQuestion({ questionId });
    const versions = await Promise.all(
      linked.map(({ id }) => this.artifacts.latest({ artifactId: id })),
    );
    const allLinked = (question.message.payload.artifacts ?? []).every(
      ({ artifactId }) => linked.some(({ id }) => id === artifactId),
    );
    if (versions.some((version) => version?.status === 'rejected')) {
      await this.withdraw({ principalId, questionId });
    } else if (
      allLinked &&
      versions.length > 0 &&
      versions.every((version) => version?.status === 'accepted')
    ) {
      await this.release({ principalId, questionId });
    }
  }

  async settled(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery?: boolean;
  }): Promise<void> {
    const questionIds = await this.artifacts.questionIdsOf({
      artifactId: props.artifact.id,
    });
    const { status } = props.version;
    for (const questionId of questionIds) {
      await this.reconsider({
        principalId: props.principalId,
        questionId,
        verdict:
          props.redelivery !== true &&
          (status === 'accepted' || status === 'rejected')
            ? status
            : null,
      });
    }
  }

  private async variantIssues(props: {
    message: MailboxQuestion;
  }): Promise<{ path: string; message: string }[]> {
    const { payload } = props.message;
    const keysByArtifact = new Map<string, string[]>();
    for (const { artifactId } of payload.artifacts ?? []) {
      const latest = await this.artifacts.latest({ artifactId });
      if (latest !== null) {
        keysByArtifact.set(
          artifactId,
          latest.variants.map(({ key }) => key),
        );
      }
    }

    const issues: { path: string; message: string }[] = [];
    for (const [questionIndex, { options }] of payload.questions.entries()) {
      for (const [optionIndex, { variant }] of options.entries()) {
        const keys =
          variant === undefined
            ? undefined
            : keysByArtifact.get(variant.artifactId);
        if (
          variant !== undefined &&
          keys !== undefined &&
          !keys.includes(variant.key)
        ) {
          issues.push({
            path: `payload.questions.${questionIndex}.options.${optionIndex}.variant.key`,
            message: 'The artifact has no variant with this key.',
          });
        }
      }
    }
    return issues;
  }

  private async withdraw(props: {
    principalId: string;
    questionId: string;
  }): Promise<void> {
    const workspaceId = await this.held.workspaceOf(props.principalId);
    if (workspaceId === null) {
      return;
    }
    const closed = await this.questions.closeUnanswered({
      id: props.questionId,
      outcome: 'withdrawn',
      workspaceId,
    });
    if (closed.kind !== 'changed') {
      return;
    }
    await this.announcements.closed({
      principalId: props.principalId,
      question: closed.question,
      item: null,
      outcome: 'withdrawn',
      answeredIn: null,
      reason: null,
    });
  }

  private async release(props: {
    principalId: string;
    questionId: string;
  }): Promise<void> {
    const released = await this.intake.release(props);
    if (released.kind === 'released') {
      await this.announcements.opened({
        principalId: props.principalId,
        item: released.item,
        resolved: released.resolved,
      });
      return;
    }
    const question = await this.held.find(props);
    if (question?.status === 'open' && question.needsYouItemId !== null) {
      await this.announceInPlace({ principalId: props.principalId, question });
    }
  }

  private async announceInPlace(props: {
    principalId: string;
    question: AgentQuestionRecord;
  }): Promise<void> {
    const { needsYouItemId } = props.question;
    if (needsYouItemId === null) {
      return;
    }
    const principal = await this.principals.find({ id: props.principalId });
    if (principal === null) {
      return;
    }
    const item = await this.items.findAgentItem({
      id: needsYouItemId,
      workspaceId: principal.workspaceId,
    });
    if (item === null || item.resolvedAt !== null) {
      return;
    }
    await this.announcements.opened({
      principalId: props.principalId,
      item,
      resolved: [],
    });
  }
}
