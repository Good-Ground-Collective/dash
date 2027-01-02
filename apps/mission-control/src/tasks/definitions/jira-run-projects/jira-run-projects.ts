import { ObjectiveMissionScope } from '#src/missions/services/objective-mission-scope/objective-mission-scope.ts';
import type { HeldEpic } from '#src/objectives/contracts/held-objective.ts';

/** The Jira projects a run on an objective works in. */
export class JiraRunProjects {
  /**
   * For an epic, the project of its key. For an initiative, whose key names a Product Discovery
   * idea, that is the Discovery project, and the project is the one most of its open epics are in,
   * the first by name of those that tie. Closed epics count only when none is open.
   */
  static of(props: {
    level: 'initiative' | 'epic';
    key: string;
    epics: readonly Pick<HeldEpic, 'url' | 'state'>[];
  }): { project: string | null; discoveryProject: string | null } {
    const own = JiraRunProjects.projectOf(props.key);
    return props.level === 'epic'
      ? { project: own, discoveryProject: null }
      : {
          project: JiraRunProjects.mostUsed(props.epics),
          discoveryProject: own,
        };
  }

  private static mostUsed(
    epics: readonly Pick<HeldEpic, 'url' | 'state'>[],
  ): string | null {
    const open = epics.filter(({ state }) => state === 'open');
    const counts = new Map<string, number>();
    for (const { url } of open.length === 0 ? epics : open) {
      const scope = ObjectiveMissionScope.of({
        provider: 'jira',
        level: 'epic',
        url,
      });
      if (scope !== null) {
        const project = JiraRunProjects.projectOf(scope.scopeId);
        counts.set(project, (counts.get(project) ?? 0) + 1);
      }
    }

    const [first] = [...counts].sort(
      ([name, count], [other, otherCount]) =>
        otherCount - count || name.localeCompare(other),
    );
    return first?.[0] ?? null;
  }

  private static projectOf(key: string): string {
    return key.slice(0, key.lastIndexOf('-'));
  }
}
