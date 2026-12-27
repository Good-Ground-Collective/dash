import { stackEnvNameSchema } from '#src/contracts/stack-file/stack-file.js';
import { stackProblemPathMax } from '#src/contracts/stack-file/stack-file-limits.js';

/** What a problem's path may name below one place in a stack file. */
interface StackSection {
  readonly fields?: ReadonlyMap<string, StackSection>;
  readonly item?: StackSection;
  /** The keys here are env names, and nothing below them is named. */
  readonly envNames?: boolean;
}

/** The path every stack file problem reports. It holds no text from the file but field names the schema knows, list indexes and the env names of a service, since any other key may be a secret or carry control characters. */
export class StackProblemPath {
  private static readonly VALUE: StackSection = {};

  private static readonly COMMAND: StackSection = {
    item: StackProblemPath.VALUE,
  };

  private static readonly SERVICE: StackSection = {
    fields: new Map([
      ['name', StackProblemPath.VALUE],
      ['image', StackProblemPath.VALUE],
      ['command', StackProblemPath.COMMAND],
      ['env', { envNames: true }],
      ['port', StackProblemPath.VALUE],
      [
        'healthCheck',
        {
          fields: new Map([
            ['command', StackProblemPath.COMMAND],
            ['intervalSeconds', StackProblemPath.VALUE],
            ['timeoutSeconds', StackProblemPath.VALUE],
            ['retries', StackProblemPath.VALUE],
            ['startPeriodSeconds', StackProblemPath.VALUE],
          ]),
        },
      ],
    ]),
  };

  private static readonly FILE: StackSection = {
    fields: new Map([
      ['image', StackProblemPath.VALUE],
      ['dockerfile', StackProblemPath.VALUE],
      [
        'services',
        {
          fields: new Map([
            ['default', { item: StackProblemPath.SERVICE }],
            ['optional', { item: StackProblemPath.SERVICE }],
          ]),
        },
      ],
    ]),
  };

  /** The dotted path of the leading segments that may be named. A number is a list index, a string a mapping key. */
  static of(segments: readonly PropertyKey[]): string {
    const named: PropertyKey[] = [];
    let section: StackSection | undefined = StackProblemPath.FILE;

    for (const segment of segments) {
      section = section && StackProblemPath.below(section, segment);
      if (!section) break;
      named.push(segment);
    }

    return named.join('.').slice(0, stackProblemPathMax);
  }

  /** The schema lets `__proto__` by and the env record refuses it on its own, so it is not named here either. */
  private static below(
    section: StackSection,
    segment: PropertyKey,
  ): StackSection | undefined {
    if (Number.isInteger(segment)) return section.item;

    const key = String(segment);
    if (!section.envNames) return section.fields?.get(key);

    return key !== '__proto__' && stackEnvNameSchema.safeParse(key).success
      ? StackProblemPath.VALUE
      : undefined;
  }
}
