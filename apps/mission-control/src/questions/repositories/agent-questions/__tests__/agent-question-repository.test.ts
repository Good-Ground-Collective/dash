import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, inject } from 'vitest';

import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { AnswerCases } from '#src/questions/__tests__/support/cases/answer-cases.ts';
import { CancelSessionCases } from '#src/questions/__tests__/support/cases/cancel-session-cases.ts';
import { ClaimCases } from '#src/questions/__tests__/support/cases/claim-cases.ts';
import { CloseCases } from '#src/questions/__tests__/support/cases/close-cases.ts';
import { DeliveryCases } from '#src/questions/__tests__/support/cases/delivery-cases.ts';
import { ItemLookupCases } from '#src/questions/__tests__/support/cases/item-lookup-cases.ts';
import { RecordCases } from '#src/questions/__tests__/support/cases/record-cases.ts';
import type { AgentQuestionRepositorySubject } from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let memory = new InMemoryAgentQuestions();

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const postgres: AgentQuestionRepositorySubject = {
  label: 'postgres',
  skip: databaseUrl === null,
  repository: () => AgentQuestionsDatabase.required(store).questions,
  reset: () => AgentQuestionsDatabase.required(store).reset(),
  needsYouItemId: () => AgentQuestionsDatabase.required(store).needsYouItemId(),
};

const inMemory: AgentQuestionRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  reset: async () => {
    memory = new InMemoryAgentQuestions();
  },
  needsYouItemId: async () => randomUUID(),
};

for (const subject of [postgres, inMemory]) {
  RecordCases.define(subject);
  AnswerCases.define(subject);
  CloseCases.define(subject);
  CancelSessionCases.define(subject);
  ClaimCases.define(subject);
  DeliveryCases.define(subject);
  ItemLookupCases.define(subject);
}
