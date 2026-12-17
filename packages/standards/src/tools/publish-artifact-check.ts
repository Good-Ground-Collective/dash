import type { FieldProblem } from '#src/messages/field-problem.js';
import type { PublishArtifactInput } from '#src/tools/publish-artifact.js';

/** The parts of a `publish_artifact` input the rules read. */
export type PublicationCheckInput = Pick<
  PublishArtifactInput,
  'path' | 'variants' | 'widths'
>;

/** The rules across the fields of a `publish_artifact` input that its schema can't state. Paths are relative to the tool's input. */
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
    if (new Set(content.widths).size === content.widths.length) return [];

    return [{ path: 'widths', message: 'Give each width once.' }];
  }

  private static repeatedKeys(content: PublicationCheckInput): FieldProblem[] {
    const keys = content.variants?.map(({ key }) => key) ?? [];
    if (new Set(keys).size === keys.length) return [];

    return [{ path: 'variants', message: 'Give each variant key once.' }];
  }
}
