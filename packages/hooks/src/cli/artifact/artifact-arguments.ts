import { type ZodError } from 'zod';

import { ArtifactUsageError } from '#src/services/artifact-publisher/artifact-errors.js';
import { variantArgumentSchema } from '#src/services/artifact-publisher/artifact-request.js';

/** Reads the parts of a `dash-hooks artifact` command line that are not a plain option. */
export class ArtifactArguments {
  static links(values: {
    repository?: string;
    branch?: string;
    ticket?: string;
    epic?: string;
    initiative?: string;
    'pull-request'?: string;
  }) {
    return {
      repository: values.repository,
      branch: values.branch,
      ticket: values.ticket,
      epic: values.epic,
      initiative: values.initiative,
      pullRequest: values['pull-request'],
    };
  }

  static variants(props: {
    variants: string[] | undefined;
    positionals: string[];
    title: string | undefined;
  }): { key: string; label: string; file: string }[] {
    const { variants, positionals, title } = props;

    if (positionals.length > 0 && variants !== undefined) {
      throw new ArtifactUsageError({
        detail: 'Give either one file or --variant options, not both',
      });
    }
    if (positionals.length > 1) {
      throw new ArtifactUsageError({
        detail: 'Give one file; use --variant for several',
      });
    }
    if (variants === undefined) {
      return positionals.map((file) => ({
        key: 'A',
        label: title ?? '',
        file,
      }));
    }

    return variants.map((entry) => variantArgumentSchema.parse(entry));
  }

  static describeIssues(error: ZodError): string {
    return error.issues
      .map(({ path, message }) =>
        path.length === 0
          ? message
          : `${path.map(String).join('.')}: ${message}`,
      )
      .join('; ');
  }
}
