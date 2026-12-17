import { describe, expect, it } from 'vitest';

import { askHuman } from '#src/tools/ask-human.js';
import {
  type CheckedQuestions,
  QuestionCheck,
} from '#src/tools/question-check.js';

const firstArtifact = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const secondArtifact = '8d2e3f40-5b6c-4d7e-9f80-0b1c2d3e4f50';

type Question = CheckedQuestions['questions'][number];

class Questions {
  static question(changes: Partial<Question> = {}): Question {
    return {
      question: 'Which layout?',
      header: 'Layout',
      options: [{ label: 'Tabs' }, { label: 'Sidebar' }],
      ...changes,
    };
  }

  static of(changes: Partial<CheckedQuestions> = {}): CheckedQuestions {
    return { questions: [Questions.question()], ...changes };
  }

  static labelled(...labels: string[]): CheckedQuestions {
    return Questions.of({
      questions: [
        Questions.question({ options: labels.map((label) => ({ label })) }),
      ],
    });
  }
}

describe('QuestionCheck recommended answers', () => {
  it('reports nothing for a sound question', () => {
    expect(QuestionCheck.problems(Questions.of())).toEqual([]);
  });

  it('reports a recommended answer that is not an option', () => {
    const content = Questions.of({
      questions: [Questions.question({ recommended: 'Somewhere else' })],
    });

    expect(QuestionCheck.problems(content)).toEqual([
      {
        path: 'questions',
        message:
          'Question 1: the recommended answer “Somewhere else” is not one of its options.',
      },
    ]);
  });

  it('accepts a recommended answer that is an option', () => {
    const content = Questions.of({
      questions: [Questions.question({ recommended: 'Tabs' })],
    });

    expect(QuestionCheck.problems(content)).toEqual([]);
  });
});

describe('QuestionCheck artifacts', () => {
  it('reports an artifact listed twice once', () => {
    const content = Questions.of({
      artifacts: [
        { artifactId: firstArtifact },
        { artifactId: firstArtifact },
        { artifactId: firstArtifact },
      ],
    });

    expect(QuestionCheck.problems(content)).toEqual([
      {
        path: 'artifacts',
        message: `Artifact ${firstArtifact} is listed more than once.`,
      },
    ]);
  });

  it('reports a variant that names an artifact not listed', () => {
    const content = Questions.of({
      artifacts: [{ artifactId: firstArtifact }],
      questions: [
        Questions.question({
          options: [
            {
              label: 'Tabs',
              variant: { artifactId: firstArtifact, key: 'tabs' },
            },
            {
              label: 'Sidebar',
              variant: { artifactId: secondArtifact, key: 'sidebar' },
            },
          ],
        }),
      ],
    });

    expect(QuestionCheck.problems(content)).toEqual([
      {
        path: 'questions',
        message: `Question 1: the variant of option “Sidebar” names artifact ${secondArtifact}, which is not listed in \`artifacts\`.`,
      },
    ]);
  });

  it('reports a variant when no artifacts are listed', () => {
    const content = Questions.of({
      questions: [
        Questions.question({
          options: [
            {
              label: 'Tabs',
              variant: { artifactId: firstArtifact, key: 'tabs' },
            },
            { label: 'Sidebar' },
          ],
        }),
      ],
    });

    expect(
      QuestionCheck.crossReferenceProblems(content).map(({ path }) => path),
    ).toEqual(['questions']);
  });
});

describe('QuestionCheck repeats and "Other"', () => {
  it('reports repeated question texts', () => {
    const content = Questions.of({
      questions: [
        Questions.question(),
        Questions.question({ header: 'Again' }),
      ],
    });

    expect(QuestionCheck.problems(content)).toEqual([
      {
        path: 'questions',
        message: 'Question 2 repeats the text of question 1.',
      },
    ]);
  });

  it('reports a repeated label once, in the question that repeats it', () => {
    expect(
      QuestionCheck.problems(Questions.labelled('Tabs', 'Tabs', 'Tabs')),
    ).toEqual([
      {
        path: 'questions.0.options',
        message: 'Question 1: the option “Tabs” is listed more than once.',
      },
    ]);
  });

  it('allows the same label in two questions', () => {
    const content = Questions.of({
      questions: [
        Questions.question(),
        Questions.question({ question: 'And then?' }),
      ],
    });

    expect(QuestionCheck.problems(content)).toEqual([]);
  });

  it.each(['Other', 'other', ' OTHER '])(
    'reports an option called %j',
    (label) => {
      expect(QuestionCheck.problems(Questions.labelled('Tabs', label))).toEqual(
        [
          {
            path: 'questions.0.options',
            message: `Question 1: the option “${label}” is not allowed, because free text is always offered as “Other”.`,
          },
        ],
      );
    },
  );
});

describe('QuestionCheck reporting', () => {
  it('reports every problem together', () => {
    const content = Questions.of({
      artifacts: [{ artifactId: firstArtifact }, { artifactId: firstArtifact }],
      questions: [
        Questions.question({
          recommended: 'Nothing',
          options: [{ label: 'Other' }, { label: 'Other' }],
        }),
      ],
    });

    expect(QuestionCheck.problems(content).map(({ path }) => path)).toEqual([
      'artifacts',
      'questions',
      'questions.0.options',
      'questions.0.options',
      'questions.0.options',
    ]);
  });

  it('keeps the rules Mission Control enforces apart from the stricter ones', () => {
    const content = Questions.labelled('Other', 'Other');

    expect(QuestionCheck.crossReferenceProblems(content)).toEqual([]);
    expect(QuestionCheck.uniquenessProblems(content)).toHaveLength(3);
  });

  it('judges the input of ask_human', () => {
    const input = askHuman.input.parse({
      context: 'Choosing.',
      blocking: true,
      questions: [Questions.question({ recommended: 'Nothing' })],
    });

    expect(QuestionCheck.problems(input)).toHaveLength(1);
  });
});
