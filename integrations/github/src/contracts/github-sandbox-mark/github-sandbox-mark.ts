import { parseLayeredBody } from '@good-ground-collective/agentic-communication-standards/bodies';
import {
  contextSandboxMarkSchema,
  type SandboxMark,
} from '@dash/integrations-core';
import { z } from 'zod';

/** The sandbox mark of a GitHub issue body or Project README. */
export class GithubSandboxMark {
  /** Null when the text has no mark or can't be read. A text that never says `sandbox` isn't parsed. */
  static of(markdown: string | null): SandboxMark | null {
    if (markdown === null || !markdown.includes('sandbox')) {
      return null;
    }

    try {
      return contextSandboxMarkSchema.parse(
        parseLayeredBody(markdown).metadata,
      );
    } catch {
      return null;
    }
  }
}

/** A body read for its mark alone, so the text goes no further than the response schema. */
export const githubSandboxMarkSchema = z
  .string()
  .nullable()
  .catch(null)
  .transform((markdown) => GithubSandboxMark.of(markdown));
