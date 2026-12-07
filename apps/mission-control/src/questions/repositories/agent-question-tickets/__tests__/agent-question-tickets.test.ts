import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { AgentQuestionTickets } from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';

const ticketUrl = 'https://github.com/acme/app/issues/11';
const refs = new Set(['acme/app#11']);

interface Subject {
  label: string;
  skip: boolean;
  reset(): Promise<void>;
  questions(): AgentQuestionRepository;
  tickets(): AgentQuestionTickets;
}

class StudioMacQuestions {
  static fresh(): InMemoryAgentQuestions {
    const questions = new InMemoryAgentQuestions();
    questions.knowReporter({
      principalId: questionIds.studioMac,
      ownerUserId: questionIds.ada,
      name: 'Studio Mac',
    });
    return questions;
  }
}

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let memory = StudioMacQuestions.fresh();

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_tickets',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const subjects: Subject[] = [
  {
    label: 'postgres',
    skip: databaseUrl === null,
    reset: () => AgentQuestionsDatabase.required(store).reset(),
    questions: () => AgentQuestionsDatabase.required(store).questions,
    tickets: () => AgentQuestionsDatabase.required(store).tickets,
  },
  {
    label: 'in-memory',
    skip: false,
    reset: async () => {
      memory = StudioMacQuestions.fresh();
    },
    questions: () => memory,
    tickets: () => memory,
  },
];

class Asked {
  static async about(
    subject: Subject,
    ticket: string | undefined,
    principalId: string = questionIds.studioMac,
  ): Promise<string> {
    const recording = AgentQuestionFixtures.recording({ principalId });
    if (ticket !== undefined) {
      recording.message.payload.links = { ticket };
    }
    await subject.questions().record(recording);
    return recording.id;
  }
}

describe.each(subjects)('questions about tickets ($label)', (subject) => {
  it.skipIf(subject.skip)(
    'lists the open questions of the ticket, newest first, with their reporter',
    async () => {
      await subject.reset();
      const older = await Asked.about(subject, ticketUrl);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const newer = await Asked.about(
        subject,
        'http://www.github.com/ACME/app/issues/11/',
      );

      const matches = await subject
        .tickets()
        .openForTicketRefs({ ownerUserId: questionIds.ada, refs });

      expect(matches.map(({ question }) => question.id)).toEqual([
        newer,
        older,
      ]);
      expect(matches[0]).toMatchObject({
        ref: 'acme/app#11',
        reporterName: 'Studio Mac',
      });
    },
  );

  it.skipIf(subject.skip)(
    'leaves out closed questions, other tickets, no ticket, and other people’s accounts',
    async () => {
      await subject.reset();
      const closed = await Asked.about(subject, ticketUrl);
      await subject.questions().close(closed, 'withdrawn', 'terminal');
      await Asked.about(subject, 'https://github.com/acme/app/issues/12');
      await Asked.about(subject, undefined);
      await Asked.about(subject, ticketUrl);

      const mine = await subject
        .tickets()
        .openForTicketRefs({ ownerUserId: questionIds.ada, refs });
      const someoneElses = await subject
        .tickets()
        .openForTicketRefs({ ownerUserId: randomUUID(), refs });

      expect(mine).toHaveLength(1);
      expect(someoneElses).toEqual([]);
    },
  );
});
