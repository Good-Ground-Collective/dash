import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { QuestionCheckSalvage } from '#src/services/tool-server/tool-input/question-check-salvage.js';

const layout = ToolServerScratch.QUESTIONS[0];

const call = {
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: ToolServerScratch.QUESTIONS,
};

let scratch: ToolServerScratch;

beforeEach(() => {
  scratch = new ToolServerScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('QuestionCheckSalvage reading a call', () => {
  it('keeps what a well-formed call says, entry by entry', () => {
    const salvaged = QuestionCheckSalvage.from({
      artifacts: [{ artifactId: 'a1' }],
      questions: [
        {
          ...layout,
          recommended: 'Tabs',
          options: [
            { label: 'Tabs', variant: { artifactId: 'a1', key: 'k' } },
            { label: 'Sidebar' },
          ],
        },
      ],
    });

    expect(salvaged).toEqual({
      artifacts: [{ artifactId: 'a1' }],
      questions: [
        {
          question: 'Which layout?',
          header: '',
          recommended: 'Tabs',
          options: [
            { label: 'Tabs', variant: { artifactId: 'a1', key: 'k' } },
            { label: 'Sidebar', variant: undefined },
          ],
        },
      ],
    });
  });
});

describe('QuestionCheckSalvage reading what is malformed', () => {
  it('stands in a value that matches nothing for each part it cannot read, so positions hold', () => {
    const salvaged = QuestionCheckSalvage.from({
      artifacts: [7],
      questions: [3, { ...layout, question: 4, options: [{}, { label: 'B' }] }],
    });

    expect(salvaged).toEqual({
      artifacts: [{ artifactId: 'unreadable artifact 0' }],
      questions: [
        {
          question: 'unreadable question 0',
          header: '',
          options: [],
          recommended: undefined,
        },
        {
          question: 'unreadable question 1',
          header: '',
          options: [
            { label: 'unreadable option 1.0', variant: undefined },
            { label: 'B', variant: undefined },
          ],
          recommended: undefined,
        },
      ],
    });
  });

  it('has no questions or artifacts to check when the call is not an object', () => {
    expect(QuestionCheckSalvage.from('text')).toEqual({
      artifacts: undefined,
      questions: [],
    });
  });
});

describe('QuestionCheckSalvage as ask_human reports it', () => {
  const asking = { startupSessionId: 'startup-session' };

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
    expect(await scratch.outboxFiles('startup-session')).toEqual([]);
  });
});

describe('QuestionCheckSalvage keeping positions', () => {
  const asking = { startupSessionId: 'startup-session' };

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

describe('QuestionCheckSalvage reading a variant without its key', () => {
  it('still says the variant names an artifact that is not listed', async () => {
    const artifactId = '019c0000-0000-7000-8000-000000000001';

    const reply = await scratch
      .askTool({ startupSessionId: 'startup-session' })
      .call({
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

describe('QuestionCheckSalvage leaving out what it cannot judge', () => {
  const asking = { startupSessionId: 'startup-session' };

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
