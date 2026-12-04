import { z } from 'zod';

import {
  type WatchMode,
  type WatchSource,
  type WatchVerdict,
  watchOverrideSchema,
  watchRuleSchema,
} from '#src/github-feed/contracts/watched-checks.ts';

const watchedCheckPolicyPropsSchema = z.object({
  rules: z
    .array(watchRuleSchema.omit({ id: true }))
    .readonly()
    .default([]),
  overrides: z.array(watchOverrideSchema).readonly().default([]),
});

/**
 * Which checks and workflows a person watches. One is watched when its repository says to
 * watch it, or a rule covers its repository and matches its name and the repository doesn't
 * say to ignore it. A repository's own word always beats the rules. A workflow is watched by
 * the same name rules and exceptions as a check.
 */
export class WatchedCheckPolicy {
  private readonly rules: z.output<
    typeof watchedCheckPolicyPropsSchema
  >['rules'];
  private readonly overrides: ReadonlyMap<string, WatchMode>;

  constructor(input: z.input<typeof watchedCheckPolicyPropsSchema> = {}) {
    const props = watchedCheckPolicyPropsSchema.parse(input);
    this.rules = props.rules;
    this.overrides = new Map(
      props.overrides.map((override) => [
        WatchedCheckPolicy.keyOf(override),
        override.mode,
      ]),
    );
  }

  /** Why the check is watched, or null when it isn't. */
  watchSource(props: {
    repository: string;
    checkName: string;
  }): WatchSource | null {
    const verdict = this.verdict(props);
    return verdict.watched ? verdict.source : null;
  }

  /** Whether the check is watched and why: the repository's own word, the first rule that covers it, or what keeps it unwatched. */
  verdict(props: { repository: string; checkName: string }): WatchVerdict {
    const override = this.overrides.get(WatchedCheckPolicy.keyOf(props));
    if (override === 'watch') {
      return { watched: true, source: 'repo' };
    }
    if (override === 'ignore') {
      return { watched: false, because: 'repository_ignored' };
    }
    const rule = this.rules.find(
      ({ repository, pattern }) =>
        WatchedCheckPolicy.coversRepository({
          pattern: repository,
          repository: props.repository,
        }) &&
        WatchedCheckPolicy.matches({ pattern, checkName: props.checkName }),
    );
    return rule === undefined
      ? { watched: false, because: 'no_rule' }
      : {
          watched: true,
          source: 'rule',
          rule: { repository: rule.repository, pattern: rule.pattern },
        };
  }

  /** Whether `pattern`, a name or `owner/name` or a prefix ending in `*`, covers the repository. A pattern without an owner is compared with the repository's name alone, whatever its case. */
  static coversRepository(props: {
    pattern: string;
    repository: string;
  }): boolean {
    const repository = props.repository.toLowerCase();
    const subject = props.pattern.includes('/')
      ? repository
      : (repository.split('/')[1] ?? repository);
    return WatchedCheckPolicy.matches({
      pattern: props.pattern.toLowerCase(),
      checkName: subject,
    });
  }

  /** Whether `pattern`, an exact name or a prefix ending in `*`, covers `checkName`. */
  static matches(props: { pattern: string; checkName: string }): boolean {
    if (props.pattern.endsWith('*')) {
      return props.checkName.startsWith(props.pattern.slice(0, -1));
    }
    return props.checkName === props.pattern;
  }

  private static keyOf(props: { repository: string; checkName: string }) {
    return `${props.repository}\u0000${props.checkName}`;
  }
}
