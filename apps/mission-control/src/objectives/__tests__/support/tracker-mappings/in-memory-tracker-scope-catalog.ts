import type { TrackerScope } from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import type {
  TrackerScopeCatalog,
  TrackerScopeCoverage,
} from '#src/objectives/repositories/tracker-scope-catalog/tracker-scope-catalog.ts';

/** Coverage set by scope key. A scope with none set is covered by nothing. */
export class InMemoryTrackerScopeCatalog implements TrackerScopeCatalog {
  readonly covered = new Map<string, TrackerScopeCoverage>();

  async describe(props: {
    scopes: readonly TrackerScope[];
  }): Promise<ReadonlyMap<string, TrackerScopeCoverage>> {
    return new Map(
      props.scopes.flatMap(({ key }) => {
        const coverage = this.covered.get(key);
        return coverage === undefined ? [] : [[key, coverage] as const];
      }),
    );
  }
}
