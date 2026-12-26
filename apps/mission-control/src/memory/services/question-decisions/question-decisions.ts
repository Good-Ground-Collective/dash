import { randomUUID } from 'node:crypto';

import {
  type AgentAnswer,
  type AgentQuestion,
  MissionScopeKey,
  type MissionScopeKeyValue,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type {
  MissionNoteFields,
  QuestionDecisionDraft,
} from '#src/memory/contracts/mission-note.ts';
import type { MissionNoteRepository } from '#src/memory/repositories/mission-notes/mission-note-repository.ts';
import { MissionNoteUpdates } from '#src/memory/services/mission-note-updates/mission-note-updates.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

const storedQuestionDecisionsPropsSchema = z.object({
  notes: z.custom<Pick<MissionNoteRepository, 'insertFromQuestion'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

type AskedPart = AgentQuestion['payload']['questions'][number];
type GivenAnswer = AgentAnswer['payload']['answers'][number];

export interface QuestionDecisions {
  /**
   * Files a `decision` for each part a person answered, in the asking agent's workspace
   * `workspaceId`, under the epic the question links to, or its initiative when it names no epic,
   * with the question's ticket.
   * An answer given in Dash keeps the parts marked `keepDecision`.
   * An answer given in the terminal keeps every part, marked or not, when the question was a routed
   * `AskUserQuestion` (it has a `toolUseId`).
   * The origin matters because a person who answered a routed `AskUserQuestion` outside Dash
   * had no `keepDecision` to set.
   * The decision keeps the question, the labels chosen joined with ", ", and the free text as the
   * reason. Its author is `ownerUserId`, the member who answered in Dash or the account's owner for a terminal answer, answered in `answeredIn`.
   * Nothing is filed for a permission ask, a question with neither link, a terminal answer to a
   * question that is not a routed `AskUserQuestion`, or a part that was skipped.
   * A part that already has a decision is left as it is, so answering again files nothing new.
   */
  keepFromAnswer(props: {
    questionId: string;
    message: AgentQuestion;
    answers: AgentAnswer['payload']['answers'];
    workspaceId: string;
    ownerUserId: string;
    answeredIn: 'dash' | 'terminal';
  }): Promise<void>;
}

/** Keeps the decisions people make by answering questions in the notes of the mission, and announces `mission.notes-changed` to the workspace for each one stored. A failed announcement is logged and never fails the decision. */
export class StoredQuestionDecisions implements QuestionDecisions {
  private readonly notes: Pick<MissionNoteRepository, 'insertFromQuestion'>;

  private readonly updates: MissionNoteUpdates;

  constructor(props: z.input<typeof storedQuestionDecisionsPropsSchema>) {
    const parsed = storedQuestionDecisionsPropsSchema.parse(props);
    this.notes = parsed.notes;
    this.updates = new MissionNoteUpdates({ liveEvents: parsed.liveEvents });
  }

  async keepFromAnswer(props: {
    questionId: string;
    message: AgentQuestion;
    answers: AgentAnswer['payload']['answers'];
    workspaceId: string;
    ownerUserId: string;
    answeredIn: 'dash' | 'terminal';
  }): Promise<void> {
    const { payload } = props.message;
    const inTerminal = props.answeredIn === 'terminal';
    if (
      payload.permission !== undefined ||
      (inTerminal && payload.toolUseId === undefined)
    ) {
      return;
    }
    const scope = StoredQuestionDecisions.scope(payload.links);
    if (scope === null) {
      return;
    }

    for (const [index, part] of payload.questions.entries()) {
      const fields =
        inTerminal || part.keepDecision === true
          ? StoredQuestionDecisions.fields(
              part,
              StoredQuestionDecisions.answerTo(part, index, props.answers),
            )
          : null;
      if (fields === null) {
        continue;
      }

      const draft: QuestionDecisionDraft = {
        id: randomUUID(),
        workspaceId: props.workspaceId,
        ownerUserId: props.ownerUserId,
        reportedBy: null,
        repository: scope.repository,
        scopeKind: scope.kind,
        scopeId: scope.id,
        ticketRef: TicketRef.of(payload.links?.ticket),
        kind: 'decision',
        fields,
        author: {
          kind: 'owner',
          answeredIn: props.answeredIn,
          questionId: props.questionId,
        },
        replaces: null,
        questionId: props.questionId,
        questionIndex: index,
        writtenAt: new Date(),
      };
      if ((await this.notes.insertFromQuestion(draft)) !== null) {
        this.updates.announce({ workspaceId: props.workspaceId, scope });
      }
    }
  }

  private static scope(
    links: AgentQuestion['payload']['links'],
  ): MissionScopeKeyValue | null {
    if (links?.epic !== undefined) {
      return MissionScopeKey.of({ kind: 'epic', id: links.epic });
    }
    if (links?.initiative !== undefined) {
      return MissionScopeKey.of({ kind: 'initiative', id: links.initiative });
    }
    return null;
  }

  private static answerTo(
    part: AskedPart,
    index: number,
    answers: GivenAnswer[],
  ): GivenAnswer | undefined {
    const atIndex = answers[index];
    if (atIndex?.question === part.question) {
      return atIndex;
    }
    return (
      answers.find((answer) => answer.question === part.question) ?? atIndex
    );
  }

  private static fields(
    part: AskedPart,
    answer: GivenAnswer | undefined,
  ): MissionNoteFields | null {
    if (answer === undefined) {
      return null;
    }
    if (answer.selected.length === 0) {
      return answer.other === undefined
        ? null
        : { question: part.question, choice: answer.other };
    }

    const fields: MissionNoteFields = {
      question: part.question,
      choice: answer.selected.join(', '),
    };
    if (answer.other !== undefined) {
      fields['reason'] = answer.other;
    }
    return fields;
  }
}
