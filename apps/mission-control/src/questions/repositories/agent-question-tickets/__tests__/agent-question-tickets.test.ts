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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ticketUrl = 'https://github.com/acme/app/issues/11';
const refs = new Set(['acme/app#11']);

interface Subject {
  label: string;
  skip: boolean;
  reset(): Promise<void>;
  questions(): AgentQuestionRepository;
  tickets(): AgentQuestionTickets;
  needsYouItemId(): Promise<string>;
}

class StudioMacQuestions {
  static fresh(): InMemoryAgentQuestions {
    const questions = new InMemoryAgentQuestions();
    questions.knowReporter({
      principalId: questionIds.studioMac,
      workspaceId: foundingWorkspaceId,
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
    needsYouItemId: () =>
      AgentQuestionsDatabase.required(store).needsYouItemId(),
  },
  {
    label: 'in-memory',
    skip: false,
    reset: async () => {
      memory = StudioMacQuestions.fresh();
    },
    questions: () => memory,
    tickets: () => memory,
    needsYouItemId: async () => randomUUID(),
  },
];

class Asked {
  static async about(
    subject: Subject,
    ticket: string | undefined,
    needsYouItemId: string | null,
  ): Promise<string> {
    const recording = AgentQuestionFixtures.recording({ needsYouItemId });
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
      const item = await subject.needsYouItemId();
      const older = await Asked.about(subject, ticketUrl, item);
      await new Promise((resolve) => setTimeout(resolve, 20));
      const newer = await Asked.about(
        subject,
        'http://www.github.com/ACME/app/issues/11/',
        item,
      );

      const matches = await subject
        .tickets()
        .openForTicketRefs({ workspaceId: foundingWorkspaceId, refs });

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
    'leaves out closed questions, other tickets, no ticket, and other workspaces’ accounts',
    async () => {
      await subject.reset();
      const item = await subject.needsYouItemId();
      const closed = await Asked.about(subject, ticketUrl, item);
      await subject.questions().close(closed, 'withdrawn', 'terminal');
      await Asked.about(subject, 'https://github.com/acme/app/issues/12', item);
      await Asked.about(subject, undefined, item);
      await Asked.about(subject, ticketUrl, item);

      const mine = await subject
        .tickets()
        .openForTicketRefs({ workspaceId: foundingWorkspaceId, refs });
      const elsewhere = await subject
        .tickets()
        .openForTicketRefs({ workspaceId: randomUUID(), refs });

      expect(mine).toHaveLength(1);
      expect(elsewhere).toEqual([]);
    },
  );
});

describe.each(subjects)('questions near a ticket ($label)', (subject) => {
  it.skipIf(subject.skip)(
    'takes a repository with an underscore as written, with trailing whitespace, and not a longer number or a lookalike name',
    async () => {
      await subject.reset();
      const item = await subject.needsYouItemId();
      const underscored = await Asked.about(
        subject,
        'https://github.com/acme/my_app/issues/11',
        item,
      );
      await Asked.about(
        subject,
        'https://github.com/acme/my-app/issues/11',
        item,
      );
      const padded = await Asked.about(subject, 'acme/my_app#11\n\t', item);
      await Asked.about(
        subject,
        'https://github.com/acme/my_app/issues/111',
        item,
      );

      const matches = await subject.tickets().openForTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(['acme/my_app#11']),
      });

      expect(matches.map(({ question }) => question.id).toSorted()).toEqual(
        [underscored, padded].toSorted(),
      );
    },
  );
});

describe.each(subjects)('questions under many tickets ($label)', (subject) => {
  it.skipIf(subject.skip)(
    'takes more tickets than Postgres has bind parameters',
    async () => {
      await subject.reset();
      const item = await subject.needsYouItemId();
      const asked = await Asked.about(subject, 'acme/app#4999', item);

      const matches = await subject.tickets().openForTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(
          Array.from({ length: 5000 }, (_, index) => `acme/app#${index}`),
        ),
      });

      expect(matches.map(({ question }) => question.id)).toEqual([asked]);
    },
  );

  it.skipIf(subject.skip)(
    'takes a Jira issue whose link names the default port',
    async () => {
      await subject.reset();
      const item = await subject.needsYouItemId();
      const asked = await Asked.about(
        subject,
        'https://acme.atlassian.net:443/browse/web-7',
        item,
      );
      await Asked.about(
        subject,
        'https://other.atlassian.net/browse/WEB-7',
        item,
      );

      const matches = await subject.tickets().openForTicketRefs({
        workspaceId: foundingWorkspaceId,
        refs: new Set(['acme.atlassian.net/browse/WEB-7']),
      });

      expect(matches.map(({ question }) => question.id)).toEqual([asked]);
    },
  );
});

describe.each(subjects)(
  'questions a Needs you item asks ($label)',
  (subject) => {
    it.skipIf(subject.skip)(
      'leaves out a held question until its artifact is released',
      async () => {
        await subject.reset();
        const item = await subject.needsYouItemId();
        await Asked.about(subject, ticketUrl, null);
        const released = await Asked.about(subject, ticketUrl, item);

        const matches = await subject
          .tickets()
          .openForTicketRefs({ workspaceId: foundingWorkspaceId, refs });

        expect(matches.map(({ question }) => question.id)).toEqual([released]);
      },
    );

    it.skipIf(subject.skip)(
      'tells which of the questions are open and asked by a Needs you item',
      async () => {
        await subject.reset();
        const item = await subject.needsYouItemId();
        const open = await Asked.about(subject, ticketUrl, item);
        const held = await Asked.about(subject, ticketUrl, null);
        const answered = await Asked.about(subject, ticketUrl, item);
        await subject.questions().close(answered, 'withdrawn', 'terminal');

        const found = await subject.tickets().openAmong({
          workspaceId: foundingWorkspaceId,
          questionIds: [open, held, answered, randomUUID()],
        });
        const elsewhere = await subject.tickets().openAmong({
          workspaceId: randomUUID(),
          questionIds: [open],
        });

        expect([...found]).toEqual([open]);
        expect(elsewhere.size).toBe(0);
      },
    );
  },
);
