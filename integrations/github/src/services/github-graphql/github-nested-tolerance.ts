import { z } from 'zod';

const githubNestedTolerancePropsSchema = z.object({
  types: z.set(z.string()),
  pathPrefix: z.array(z.union([z.string(), z.int()])),
  includesPrefix: z
    .boolean()
    .default(false)
    .describe('Also tolerates an error whose path is `pathPrefix` itself.'),
});

/** Errors of these types are tolerated when their path starts with `pathPrefix` and goes deeper than it, or is it when `includesPrefix`, and fatal anywhere else, including when GitHub gives no path. */
export class GithubNestedTolerance {
  private readonly types: ReadonlySet<string>;
  private readonly pathPrefix: readonly (string | number)[];
  private readonly includesPrefix: boolean;

  constructor(props: z.input<typeof githubNestedTolerancePropsSchema>) {
    const parsed = githubNestedTolerancePropsSchema.parse(props);
    this.types = parsed.types;
    this.pathPrefix = parsed.pathPrefix;
    this.includesPrefix = parsed.includesPrefix;
  }

  /** Whether an error of `type` at `path` leaves the rest of the data usable. */
  accepts(props: {
    type: string;
    path: readonly (string | number)[] | undefined;
  }): boolean {
    const { path } = props;
    return (
      path !== undefined &&
      this.types.has(props.type) &&
      (path.length > this.pathPrefix.length ||
        (this.includesPrefix && path.length === this.pathPrefix.length)) &&
      this.pathPrefix.every((segment, index) => path[index] === segment)
    );
  }
}
