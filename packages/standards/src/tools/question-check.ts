import type { z } from 'zod';

import type { agentQuestion } from '#src/messages/agent/agent-question.js';
import type { ToolProblem } from '#src/tools/tool-problem.js';

/** The parts of an `agent.question` payload the rules read, so the same check judges a whole payload and the input of `ask_human`. */
export type CheckedQuestions = Pick<
  z.input<typeof agentQuestion.payload>,
  'questions' | 'artifacts'
>;

type CheckedQuestion = CheckedQuestions['questions'][number];

/** The rules across the fields of a question that its schema can't state. Paths are relative to the payload. */
export class QuestionCheck {
  private static readonly OTHER_LABEL = 'other';

  /** Every problem with the question, so a writer can fix them in one pass. */
  static problems(content: CheckedQuestions): ToolProblem[] {
    return [
      ...QuestionCheck.crossReferenceProblems(content),
      ...QuestionCheck.uniquenessProblems(content),
    ];
  }

  /** A recommended answer that isn't an option, an artifact listed twice and an option variant that names an artifact not listed. Mission Control has always enforced these. */
  static crossReferenceProblems(content: CheckedQuestions): ToolProblem[] {
    const listed = new Set(
      content.artifacts?.map(({ artifactId }) => artifactId),
    );

    return [
      ...QuestionCheck.repeatedArtifacts(content),
      ...content.questions.flatMap((question, index) => [
        ...QuestionCheck.recommendedProblems(question, index),
        ...QuestionCheck.variantProblems(question, index, listed),
      ]),
    ];
  }

  /** Repeated question texts, repeated option labels and an option called "Other". */
  static uniquenessProblems(content: CheckedQuestions): ToolProblem[] {
    return [
      ...QuestionCheck.repeatedQuestions(content),
      ...content.questions.flatMap((question, index) => [
        ...QuestionCheck.repeatedLabels(question, index),
        ...QuestionCheck.otherOptions(question, index),
      ]),
    ];
  }

  private static repeatedArtifacts(content: CheckedQuestions): ToolProblem[] {
    const seen = new Set<string>();
    const reported = new Set<string>();
    const problems: ToolProblem[] = [];

    for (const { artifactId } of content.artifacts ?? []) {
      if (seen.has(artifactId) && !reported.has(artifactId)) {
        reported.add(artifactId);
        problems.push({
          path: 'artifacts',
          message: `Artifact ${artifactId} is listed more than once.`,
        });
      }
      seen.add(artifactId);
    }

    return problems;
  }

  private static recommendedProblems(
    question: CheckedQuestion,
    index: number,
  ): ToolProblem[] {
    const { recommended, options } = question;
    if (
      recommended === undefined ||
      options.some(({ label }) => label === recommended)
    ) {
      return [];
    }

    return [
      {
        path: 'questions',
        message: `Question ${index + 1}: the recommended answer “${recommended}” is not one of its options.`,
      },
    ];
  }

  private static variantProblems(
    question: CheckedQuestion,
    index: number,
    listed: ReadonlySet<string>,
  ): ToolProblem[] {
    return question.options.flatMap(({ label, variant }) =>
      variant === undefined || listed.has(variant.artifactId)
        ? []
        : [
            {
              path: 'questions',
              message: `Question ${index + 1}: the variant of option “${label}” names artifact ${variant.artifactId}, which is not listed in \`artifacts\`.`,
            },
          ],
    );
  }

  private static repeatedQuestions(content: CheckedQuestions): ToolProblem[] {
    const firstSeen = new Map<string, number>();
    const problems: ToolProblem[] = [];

    content.questions.forEach(({ question }, index) => {
      const first = firstSeen.get(question);
      if (first === undefined) {
        firstSeen.set(question, index);

        return;
      }
      problems.push({
        path: 'questions',
        message: `Question ${index + 1} repeats the text of question ${first + 1}.`,
      });
    });

    return problems;
  }

  private static repeatedLabels(
    question: CheckedQuestion,
    index: number,
  ): ToolProblem[] {
    const seen = new Set<string>();
    const reported = new Set<string>();
    const problems: ToolProblem[] = [];

    for (const { label } of question.options) {
      if (seen.has(label) && !reported.has(label)) {
        reported.add(label);
        problems.push({
          path: `questions.${index}.options`,
          message: `Question ${index + 1}: the option “${label}” is listed more than once.`,
        });
      }
      seen.add(label);
    }

    return problems;
  }

  private static otherOptions(
    question: CheckedQuestion,
    index: number,
  ): ToolProblem[] {
    return question.options
      .filter(
        ({ label }) => label.trim().toLowerCase() === QuestionCheck.OTHER_LABEL,
      )
      .map(({ label }) => ({
        path: `questions.${index}.options`,
        message: `Question ${index + 1}: the option “${label}” is not allowed, because free text is always offered as “Other”.`,
      }));
  }
}
