import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';

const layout = ToolServerScratch.QUESTIONS[0];

const call = {
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: ToolServerScratch.QUESTIONS,
};

const asking = { startupSessionId: 'startup-session' };

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('AskHumanTool running the checks on a malformed call', () => {
  it('still runs every cross-field check on the questions around a malformed one', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      blocking: 'yes',
      artifacts: [{ artifactId: 'x' }, { artifactId: 'x' }],
      questions: [
        { ...layout, recommended: 'Zed' },
        {
          ...layout,
          header: 'Again',
          options: [{ label: 'Other' }, { label: 'X' }, { label: 'X' }],
        },
        { ...layout, question: 'Third?', options: [] },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'artifacts.0.artifactId: Invalid UUID',
          'artifacts.1.artifactId: Invalid UUID',
          'questions.2.options: Too small: expected array to have >=2 items',
          'blocking: Invalid input: expected boolean, received string',
          'artifacts.1.artifactId: Artifact x is listed more than once.',
          'questions.0.recommended: Question 1: the recommended answer “Zed” is not one of its options.',
          'questions.1.question: Question 2 repeats the text of question 1.',
          'questions.1.options.2.label: Question 2: the option “X” is listed more than once.',
          'questions.1.options.0.label: Question 2: the option “Other” is not allowed, because free text is always offered as “Other”.',
        ],
      }),
    );
    expect(await scratch.outboxNames('startup-session')).toEqual([]);
  });
});

describe('AskHumanTool keeping the position of each question', () => {
  it('keeps the position of each entry in the paths when the malformed one comes first', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      questions: ['not a question', { ...layout, recommended: 'Accordion' }],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'questions.0: Invalid input: expected object, received string',
          'questions.1.recommended: Question 2: the recommended answer “Accordion” is not one of its options.',
        ],
      }),
    );
  });

  it('reports the cross-field faults of a question that is malformed in another field', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      questions: [
        {
          ...layout,
          header: 'A header of more than thirty characters',
          options: [{ label: 'Tabs' }, { label: 'Tabs' }],
        },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'questions.0.header: Too big: expected string to have <=30 characters',
          'questions.0.options.1.label: Question 1: the option “Tabs” is listed more than once.',
        ],
      }),
    );
  });
});

describe('AskHumanTool reading a variant without its key', () => {
  it('still says the variant names an artifact that is not listed', async () => {
    const artifactId = '019c0000-0000-7000-8000-000000000001';

    const reply = await scratch.askTool(asking).call({
      ...call,
      questions: [
        {
          ...layout,
          options: [
            { label: 'Tabs', variant: { artifactId } },
            { label: 'Sidebar' },
          ],
        },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'questions.0.options.0.variant.key: Invalid input: expected string, received undefined',
          `questions.0.options.0.variant.artifactId: Question 1: the variant of option “Tabs” names artifact ${artifactId}, which is not listed in \`artifacts\`.`,
        ],
      }),
    );
  });
});

describe('AskHumanTool leaving out what it cannot judge', () => {
  it('does not say a variant names an artifact that is not listed when that artifact is the malformed entry', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      artifacts: [{ artifactId: 'not-a-uuid' }],
      questions: [
        {
          ...layout,
          options: [
            { label: 'Tabs', variant: { artifactId: 'not-a-uuid', key: 'a' } },
            { label: 'Sidebar' },
          ],
        },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'artifacts.0.artifactId: Invalid UUID',
          'questions.0.options.0.variant.artifactId: Invalid UUID',
        ],
      }),
    );
  });

  it('does not judge a recommended answer against options it cannot read', async () => {
    const reply = await scratch.askTool(asking).call({
      ...call,
      questions: [
        { ...layout, options: [{ label: 'Tabs' }, {}], recommended: 'Other' },
      ],
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'ask_human',
        problems: [
          'questions.0.options.1.label: Invalid input: expected string, received undefined',
        ],
      }),
    );
  });
});
