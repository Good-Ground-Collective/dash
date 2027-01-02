import { z } from 'zod';

const longestName = 100;

/** A name as one line of plain words: line breaks, control and formatting characters become spaces. */
const oneLineNameSchema = z.string().transform((name) =>
  name
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ')
    .trim()
    .slice(0, longestName),
);

/** What a first message says about a starter whose Jira account Dash doesn't know. */
export class UnmatchedStarterNote {
  /** One line naming them, or none for a name with nothing to show. The name is quoted, as the person typed it for themselves. */
  static of(name: string): string[] {
    const shown = oneLineNameSchema.parse(name);
    return shown === ''
      ? []
      : [
          `Dash doesn't know the Jira account of the person who started this. Name them, ${JSON.stringify(shown)}, in each new Jira ticket you create.`,
        ];
  }
}
