import type { z } from 'zod';

import type { agentQuestion } from '#src/messages/agent/agent-question.js';
import type { FieldProblem } from '#src/messages/field-problem.js';

/** The parts of an `agent.question` payload the rules read, so the same check judges a whole payload and the input of `ask_human`. */
export type QuestionCheckInput = Pick<
  z.input<typeof agentQuestion.payload>,
  'questions' | 'artifacts'
>;

type QuestionToCheck = QuestionCheckInput['questions'][number];

/** The rules across the fields of a question that its schema can't state. Paths are relative to the `agent.question` payload. */
export class AgentQuestionCheck {
  private static readonly OTHER_LABEL = 'other';

  /** Every problem with the question, so a writer can fix them in one pass. */
  static problems(content: QuestionCheckInput): FieldProblem[] {
    return [
      ...AgentQuestionCheck.recommendedAndArtifactProblems(content),
      ...AgentQuestionCheck.repeatsAndOtherOptionProblems(content),
    ];
  }

  /** A recommended answer that isn't an option, an artifact listed twice and an option variant that names an artifact not listed. Mission Control applies these to every question it receives. */
  static recommendedAndArtifactProblems(
    content: QuestionCheckInput,
  ): FieldProblem[] {
    const listed = new Set(
      content.artifacts?.map(({ artifactId }) => artifactId),
    );

    return [
      ...AgentQuestionCheck.repeatedArtifacts(content),
      ...content.questions.flatMap((question, index) => [
        ...AgentQuestionCheck.recommendedProblems(question, index),
        ...AgentQuestionCheck.variantProblems(question, index, listed),
      ]),
    ];
  }

  /** Repeated question texts, repeated option labels and an option called "Other". */
  static repeatsAndOtherOptionProblems(
    content: QuestionCheckInput,
  ): FieldProblem[] {
    return [
      ...AgentQuestionCheck.repeatedQuestions(content),
      ...content.questions.flatMap((question, index) => [
        ...AgentQuestionCheck.repeatedLabels(question, index),
        ...AgentQuestionCheck.otherOptions(question, index),
      ]),
    ];
  }

  private static repeatedArtifacts(
    content: QuestionCheckInput,
  ): FieldProblem[] {
    const seen = new Set<string>();
    const reported = new Set<string>();
    const problems: FieldProblem[] = [];

    (content.artifacts ?? []).forEach(({ artifactId }, artifactIndex) => {
      if (seen.has(artifactId) && !reported.has(artifactId)) {
        reported.add(artifactId);
        problems.push({
          path: `artifacts.${artifactIndex}.artifactId`,
          message: `Artifact ${artifactId} is listed more than once.`,
        });
      }
      seen.add(artifactId);
    });

    return problems;
  }

  private static recommendedProblems(
    question: QuestionToCheck,
    index: number,
  ): FieldProblem[] {
    const { recommended, options } = question;
    if (
      recommended === undefined ||
      options.some(({ label }) => label === recommended)
    ) {
      return [];
    }

    return [
      {
        path: `questions.${index}.recommended`,
        message: `Question ${index + 1}: the recommended answer “${recommended}” is not one of its options.`,
      },
    ];
  }

  private static variantProblems(
    question: QuestionToCheck,
    index: number,
    listed: ReadonlySet<string>,
  ): FieldProblem[] {
    return question.options.flatMap(({ label, variant }, optionIndex) =>
      variant === undefined || listed.has(variant.artifactId)
        ? []
        : [
            {
              path: `questions.${index}.options.${optionIndex}.variant.artifactId`,
              message: `Question ${index + 1}: the variant of option “${label}” names artifact ${variant.artifactId}, which is not listed in \`artifacts\`.`,
            },
          ],
    );
  }

  private static repeatedQuestions(
    content: QuestionCheckInput,
  ): FieldProblem[] {
    const firstSeen = new Map<string, number>();
    const problems: FieldProblem[] = [];

    content.questions.forEach(({ question }, index) => {
      const first = firstSeen.get(question);
      if (first === undefined) {
        firstSeen.set(question, index);

        return;
      }
      problems.push({
        path: `questions.${index}.question`,
        message: `Question ${index + 1} repeats the text of question ${first + 1}.`,
      });
    });

    return problems;
  }

  private static repeatedLabels(
    question: QuestionToCheck,
    index: number,
  ): FieldProblem[] {
    const seen = new Set<string>();
    const reported = new Set<string>();
    const problems: FieldProblem[] = [];

    question.options.forEach(({ label }, optionIndex) => {
      if (seen.has(label) && !reported.has(label)) {
        reported.add(label);
        problems.push({
          path: `questions.${index}.options.${optionIndex}.label`,
          message: `Question ${index + 1}: the option “${label}” is listed more than once.`,
        });
      }
      seen.add(label);
    });

    return problems;
  }

  private static otherOptions(
    question: QuestionToCheck,
    index: number,
  ): FieldProblem[] {
    return question.options.flatMap(({ label }, optionIndex) =>
      label.trim().toLowerCase() === AgentQuestionCheck.OTHER_LABEL
        ? [
            {
              path: `questions.${index}.options.${optionIndex}.label`,
              message: `Question ${index + 1}: the option “${label}” is not allowed, because free text is always offered as “Other”.`,
            },
          ]
        : [],
    );
  }
}
