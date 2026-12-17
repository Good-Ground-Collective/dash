import type { PublishArtifactInput } from '#src/tools/publish-artifact.js';
import type { ToolProblem } from '#src/tools/tool-problem.js';

/** The parts of a `publish_artifact` input the rules read. */
export type CheckedPublication = Pick<
  PublishArtifactInput,
  'path' | 'variants' | 'widths'
>;

/** The rules across the fields of a `publish_artifact` input that its schema can't state. */
export class PublishArtifactCheck {
  /** Every problem with the input, so a writer can fix them in one pass. */
  static problems(content: CheckedPublication): ToolProblem[] {
    return [
      ...PublishArtifactCheck.sourceProblems(content),
      ...PublishArtifactCheck.repeatedWidths(content),
      ...PublishArtifactCheck.repeatedKeys(content),
    ];
  }

  private static sourceProblems(content: CheckedPublication): ToolProblem[] {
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

  private static repeatedWidths(content: CheckedPublication): ToolProblem[] {
    if (new Set(content.widths).size === content.widths.length) return [];

    return [{ path: 'widths', message: 'Give each width once.' }];
  }

  private static repeatedKeys(content: CheckedPublication): ToolProblem[] {
    const keys = content.variants?.map(({ key }) => key) ?? [];
    if (new Set(keys).size === keys.length) return [];

    return [{ path: 'variants', message: 'Give each variant key once.' }];
  }
}
