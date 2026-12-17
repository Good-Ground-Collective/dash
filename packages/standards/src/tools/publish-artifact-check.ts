import type { FieldProblem } from '#src/messages/field-problem.js';
import { RepeatedValues } from '#src/checks/repeated-values.js';
import type { PublishArtifactInput } from '#src/tools/publish-artifact.js';

/** The parts of a `publish_artifact` input the rules read. */
export type PublicationCheckInput = Pick<
  PublishArtifactInput,
  'path' | 'variants' | 'widths'
>;

/** The rules across the fields of a `publish_artifact` input that its schema can't state. Paths are relative to the tool's input. A repeated width or variant key is reported once, at the first entry that repeats an earlier one, such as `widths.1` or `variants.1.key`. */
export class PublishArtifactCheck {
  /** Every problem with the input, so a writer can fix them in one pass. */
  static problems(content: PublicationCheckInput): FieldProblem[] {
    return [
      ...PublishArtifactCheck.sourceProblems(content),
      ...PublishArtifactCheck.repeatedWidths(content),
      ...PublishArtifactCheck.repeatedKeys(content),
    ];
  }

  private static sourceProblems(
    content: PublicationCheckInput,
  ): FieldProblem[] {
    const hasPath = content.path !== undefined;
    const hasVariants = content.variants !== undefined;
    if (hasPath === hasVariants) {
      return [
        {
          path: hasPath ? 'variants' : 'path',
          message: hasPath
            ? 'Give either `path` or `variants`, not both.'
            : 'Give either `path` or `variants`.',
        },
      ];
    }

    return [];
  }

  private static repeatedWidths(
    content: PublicationCheckInput,
  ): FieldProblem[] {
    return RepeatedValues.in(content.widths).map(({ index }) => ({
      path: `widths.${index}`,
      message: 'Give each width once.',
    }));
  }

  private static repeatedKeys(content: PublicationCheckInput): FieldProblem[] {
    const keys = content.variants?.map(({ key }) => key) ?? [];

    return RepeatedValues.in(keys).map(({ index }) => ({
      path: `variants.${index}.key`,
      message: 'Give each variant key once.',
    }));
  }
}
