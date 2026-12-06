import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  type AgentQuestion,
  agentQuestion,
} from '#src/messages/agent/agent-question.js';

await MessageContract.describe(agentQuestion);

const question = {
  question: 'Which approach should the widget cache use?',
  header: 'Cache',
  multiSelect: false,
  options: [
    { label: 'In memory', description: 'Fast, lost on restart' },
    { label: 'On disk' },
  ],
};

const message = {
  schemaVersion: '1.0',
  kind: 'agent.question',
  id: '9d2e4b6a-1c3f-4a5b-8e7d-0f1a2b3c4d5e',
  emittedAt: '2026-11-27T09:30:00Z',
  payload: {
    sessionId: '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b',
    harness: 'claude-code',
    context: 'I am adding a cache to `example/widgets`.',
    questions: [question],
    blocking: true,
  },
};

type Payload = AgentQuestion['payload'];
type Question = Payload['questions'][number];
type Option = Question['options'][number];

/** Builds messages for the tests: a valid base with one part replaced. */
class QuestionMessages {
  static withPayload(changes: Partial<Payload>) {
    return { ...message, payload: { ...message.payload, ...changes } };
  }

  static withQuestion(changes: Partial<Question>) {
    return QuestionMessages.withPayload({
      questions: [{ ...question, ...changes }],
    });
  }

  static withOption(changes: Partial<Option>) {
    return QuestionMessages.withQuestion({
      options: [{ label: 'A', ...changes }, { label: 'B' }],
    });
  }
}

const { withPayload, withQuestion, withOption } = QuestionMessages;

const artifactId = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

describe('agentQuestion', () => {
  it('parses a question with links, a recommendation and a tool call', () => {
    const full = withPayload({
      agentId: 'a1b2c3d4',
      links: {
        repository: 'example/widgets',
        branch: 'feat/cache',
        ticket: '#12',
        pullRequest: '#34',
      },
      toolUseId: 'toolu_01ExampleToolUse',
      questions: [{ ...question, recommended: 'On disk' }],
    });

    expect(agentQuestion.schema.parse(full)).toEqual(full);
  });

  it('defaults multiSelect to false', () => {
    const { multiSelect: _multiSelect, ...bare } = question;
    const parsed = agentQuestion.schema.parse({
      ...message,
      payload: { ...message.payload, questions: [bare] },
    });

    expect(parsed.payload.questions[0]?.multiSelect).toBe(false);
  });

  it('strips an attachment field the schema does not define yet', () => {
    const parsed = agentQuestion.schema.parse({
      ...message,
      payload: { ...message.payload, attachments: [{ name: 'log.txt' }] },
    });

    expect(parsed).toEqual(message);
  });

  it('requires blocking', () => {
    const { blocking: _blocking, ...payload } = message.payload;

    expect(
      agentQuestion.schema.safeParse({ ...message, payload }).success,
    ).toBe(false);
  });
});

describe('agentQuestion counts', () => {
  const questions = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...question,
      question: `Question ${index}?`,
    }));
  const options = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ label: `Option ${index}` }));

  it.each([
    { count: 0, success: false },
    { count: 1, success: true },
    { count: 4, success: true },
    { count: 5, success: false },
  ])('accepts $count questions: $success', ({ count, success }) => {
    expect(
      agentQuestion.schema.safeParse(
        withPayload({ questions: questions(count) }),
      ).success,
    ).toBe(success);
  });

  it.each([
    { count: 1, success: false },
    { count: 2, success: true },
    { count: 4, success: true },
    { count: 5, success: false },
  ])('accepts $count options: $success', ({ count, success }) => {
    expect(
      agentQuestion.schema.safeParse(withQuestion({ options: options(count) }))
        .success,
    ).toBe(success);
  });
});

describe('agentQuestion text limits', () => {
  it.each([
    {
      field: 'context',
      limit: 4000,
      build: (text: string) => withPayload({ context: text }),
    },
    {
      field: 'questions[].question',
      limit: 2000,
      build: (text: string) => withQuestion({ question: text }),
    },
    {
      field: 'questions[].header',
      limit: 30,
      build: (text: string) => withQuestion({ header: text }),
    },
    {
      field: 'questions[].options[].label',
      limit: 200,
      build: (text: string) => withOption({ label: text }),
    },
    {
      field: 'questions[].options[].description',
      limit: 500,
      build: (text: string) => withOption({ description: text }),
    },
    {
      field: 'questions[].options[].preview',
      limit: 4000,
      build: (text: string) => withOption({ preview: text }),
    },
    {
      field: 'questions[].recommended',
      limit: 200,
      build: (text: string) => withQuestion({ recommended: text }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(
        agentQuestion.schema.safeParse(build('x'.repeat(limit))).success,
      ).toBe(true);
      expect(
        agentQuestion.schema.safeParse(build('x'.repeat(limit + 1))).success,
      ).toBe(false);
    },
  );
});

describe('agentQuestion identifier limits', () => {
  it.each([
    {
      field: 'sessionId',
      limit: 256,
      build: (text: string) => withPayload({ sessionId: text }),
    },
    {
      field: 'agentId',
      limit: 256,
      build: (text: string) => withPayload({ agentId: text }),
    },
    {
      field: 'harness',
      limit: 64,
      filler: 'a',
      build: (text: string) => withPayload({ harness: text }),
    },
    {
      field: 'toolUseId',
      limit: 256,
      build: (text: string) => withPayload({ toolUseId: text }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, filler, build }) => {
      const fill = filler ?? 'x';
      expect(
        agentQuestion.schema.safeParse(build(fill.repeat(limit))).success,
      ).toBe(true);
      expect(
        agentQuestion.schema.safeParse(build(fill.repeat(limit + 1))).success,
      ).toBe(false);
    },
  );
});

describe('agentQuestion link limits', () => {
  it.each([
    {
      field: 'links.repository',
      limit: 256,
      build: (text: string) => withPayload({ links: { repository: text } }),
    },
    {
      field: 'links.branch',
      limit: 256,
      build: (text: string) => withPayload({ links: { branch: text } }),
    },
    {
      field: 'links.ticket',
      limit: 512,
      build: (text: string) => withPayload({ links: { ticket: text } }),
    },
    {
      field: 'links.pullRequest',
      limit: 512,
      build: (text: string) => withPayload({ links: { pullRequest: text } }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(
        agentQuestion.schema.safeParse(build('x'.repeat(limit))).success,
      ).toBe(true);
      expect(
        agentQuestion.schema.safeParse(build('x'.repeat(limit + 1))).success,
      ).toBe(false);
    },
  );

  it('rejects an empty context and an empty header', () => {
    expect(
      agentQuestion.schema.safeParse(withPayload({ context: '' })).success,
    ).toBe(false);
    expect(
      agentQuestion.schema.safeParse(withQuestion({ header: '' })).success,
    ).toBe(false);
  });
});

describe('agentQuestion artifact references', () => {
  const references = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      artifactId: `7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4${index}`,
    }));

  it.each([
    { count: 0, success: false },
    { count: 1, success: true },
    { count: 4, success: true },
    { count: 5, success: false },
  ])('accepts $count artifacts: $success', ({ count, success }) => {
    expect(
      agentQuestion.schema.safeParse(
        withPayload({ artifacts: references(count) }),
      ).success,
    ).toBe(success);
  });

  it.each([
    { key: 'x'.repeat(32), success: true },
    { key: 'x'.repeat(33), success: false },
    { key: '', success: false },
    { key: 'has space', success: false },
    { key: 'a_b-C9', success: true },
  ])('accepts variant key "$key": $success', ({ key, success }) => {
    expect(
      agentQuestion.schema.safeParse(
        withOption({ variant: { artifactId, key } }),
      ).success,
    ).toBe(success);
  });

  it('rejects an artifactId that is not a UUID, in artifacts and in a variant', () => {
    expect(
      agentQuestion.schema.safeParse(
        withPayload({ artifacts: [{ artifactId: 'not-a-uuid' }] }),
      ).success,
    ).toBe(false);
    expect(
      agentQuestion.schema.safeParse(
        withOption({ variant: { artifactId: 'not-a-uuid', key: 'a' } }),
      ).success,
    ).toBe(false);
  });
});
