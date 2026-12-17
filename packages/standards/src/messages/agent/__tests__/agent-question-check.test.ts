import { describe, expect, it } from 'vitest';

import {
  AgentQuestionCheck,
  type QuestionCheckInput,
} from '#src/messages/agent/agent-question-check.js';

const firstArtifact = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
const secondArtifact = '8d2e3f40-5b6c-4d7e-9f80-0b1c2d3e4f50';

type Question = QuestionCheckInput['questions'][number];

class Questions {
  static question(changes: Partial<Question> = {}): Question {
    return {
      question: 'Which layout?',
      header: 'Layout',
      options: [{ label: 'Tabs' }, { label: 'Sidebar' }],
      ...changes,
    };
  }

  static of(changes: Partial<QuestionCheckInput> = {}): QuestionCheckInput {
    return { questions: [Questions.question()], ...changes };
  }

  static labelled(...labels: string[]): QuestionCheckInput {
    return Questions.of({
      questions: [
        Questions.question({ options: labels.map((label) => ({ label })) }),
      ],
    });
  }
}

describe('QuestionCheck recommended answers', () => {
  it('reports nothing for a sound question', () => {
    expect(AgentQuestionCheck.problems(Questions.of())).toEqual([]);
  });

  it('reports a recommended answer that is not an option', () => {
    const content = Questions.of({
      questions: [Questions.question({ recommended: 'Somewhere else' })],
    });

    expect(AgentQuestionCheck.problems(content)).toEqual([
      {
        path: 'questions.0.recommended',
        message:
          'Question 1: the recommended answer “Somewhere else” is not one of its options.',
      },
    ]);
  });

  it('accepts a recommended answer that is an option', () => {
    const content = Questions.of({
      questions: [Questions.question({ recommended: 'Tabs' })],
    });

    expect(AgentQuestionCheck.problems(content)).toEqual([]);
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

    expect(AgentQuestionCheck.problems(content)).toEqual([
      {
        path: 'artifacts.1.artifactId',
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

    expect(AgentQuestionCheck.problems(content)).toEqual([
      {
        path: 'questions.0.options.1.variant.artifactId',
        message: `Question 1: the variant of option “Sidebar” names artifact ${secondArtifact}, which is not listed in \`artifacts\`.`,
      },
    ]);
  });
});

describe('QuestionCheck variants', () => {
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

    expect(AgentQuestionCheck.recommendedAndArtifactProblems(content)).toEqual([
      {
        path: 'questions.0.options.0.variant.artifactId',
        message: `Question 1: the variant of option “Tabs” names artifact ${firstArtifact}, which is not listed in \`artifacts\`.`,
      },
    ]);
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

    expect(AgentQuestionCheck.problems(content)).toEqual([
      {
        path: 'questions.1.question',
        message: 'Question 2 repeats the text of question 1.',
      },
    ]);
  });
});

describe('QuestionCheck repeated question texts', () => {
  it('reports a repeated question text once, at the first entry that repeats it', () => {
    const texts = (...list: string[]) =>
      Questions.of({
        questions: list.map((question) => Questions.question({ question })),
      });

    expect(AgentQuestionCheck.problems(texts('Q', 'Q', 'Q'))).toEqual([
      {
        path: 'questions.1.question',
        message: 'Question 2 repeats the text of question 1.',
      },
    ]);
    expect(
      AgentQuestionCheck.problems(texts('Q', 'R', 'Q', 'R')).map(
        ({ path }) => path,
      ),
    ).toEqual(['questions.2.question', 'questions.3.question']);
  });
});

describe('QuestionCheck repeated labels and "Other"', () => {
  it('reports a repeated label once, in the question that repeats it', () => {
    expect(
      AgentQuestionCheck.problems(Questions.labelled('Tabs', 'Tabs', 'Tabs')),
    ).toEqual([
      {
        path: 'questions.0.options.1.label',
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

    expect(AgentQuestionCheck.problems(content)).toEqual([]);
  });

  it.each(['Other', 'other', ' OTHER '])(
    'reports an option called %j',
    (label) => {
      expect(
        AgentQuestionCheck.problems(Questions.labelled('Tabs', label)),
      ).toEqual([
        {
          path: 'questions.0.options.1.label',
          message: `Question 1: the option “${label}” is not allowed, because free text is always offered as “Other”.`,
        },
      ]);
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

    expect(AgentQuestionCheck.problems(content)).toEqual([
      {
        path: 'artifacts.1.artifactId',
        message: `Artifact ${firstArtifact} is listed more than once.`,
      },
      {
        path: 'questions.0.recommended',
        message:
          'Question 1: the recommended answer “Nothing” is not one of its options.',
      },
      {
        path: 'questions.0.options.1.label',
        message: 'Question 1: the option “Other” is listed more than once.',
      },
      {
        path: 'questions.0.options.0.label',
        message:
          'Question 1: the option “Other” is not allowed, because free text is always offered as “Other”.',
      },
      {
        path: 'questions.0.options.1.label',
        message:
          'Question 1: the option “Other” is not allowed, because free text is always offered as “Other”.',
      },
    ]);
  });

  it('keeps the rules Mission Control enforces apart from the repeat and "Other" rules', () => {
    const content = Questions.labelled('Other', 'Other');

    expect(AgentQuestionCheck.recommendedAndArtifactProblems(content)).toEqual(
      [],
    );
    expect(AgentQuestionCheck.repeatsAndOtherOptionProblems(content)).toEqual([
      {
        path: 'questions.0.options.1.label',
        message: 'Question 1: the option “Other” is listed more than once.',
      },
      {
        path: 'questions.0.options.0.label',
        message:
          'Question 1: the option “Other” is not allowed, because free text is always offered as “Other”.',
      },
      {
        path: 'questions.0.options.1.label',
        message:
          'Question 1: the option “Other” is not allowed, because free text is always offered as “Other”.',
      },
    ]);
  });
});
