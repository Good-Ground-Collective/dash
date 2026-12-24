import { z } from 'zod';

const issueUrlSchema = z
  .string()
  .regex(/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/u)
  .transform((url) => {
    const [owner, name, , number] = new URL(url).pathname.slice(1).split('/');
    return { repository: `${owner}/${name}`, number: Number(number) };
  });

/** The repository and number a GitHub issue's URL names. */
export class GithubIssueReference {
  /** Null for any other URL. */
  static of(url: string) {
    return issueUrlSchema.safeParse(url).data ?? null;
  }
}
