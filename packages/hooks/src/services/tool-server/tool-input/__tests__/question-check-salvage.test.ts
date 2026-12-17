import { describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { QuestionCheckSalvage } from '#src/services/tool-server/tool-input/question-check-salvage.js';

const layout = ToolServerScratch.QUESTIONS[0];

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
