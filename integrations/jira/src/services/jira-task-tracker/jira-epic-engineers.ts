import type { ObjectiveEngineer } from '@dash/integrations-core';

import {
  type JiraEngineerFieldIds,
  JiraEngineers,
} from '#src/contracts/jira-engineers.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';

/** Decides each epic's engineer: its own Assigned Engineer, else the Engineer of its idea, marked inherited. */
export class JiraEpicEngineers {
  /**
   * `ideasById` are the followed ideas. An epic with no idea among them is looked up through
   * its issue links, and those ideas are read with `readIdeas` in one call.
   */
  static async resolve(props: {
    epics: readonly JiraIssue[];
    ideaIdsByEpic: ReadonlyMap<string, readonly string[]>;
    ideas: readonly JiraIssue[];
    fieldIds: JiraEngineerFieldIds;
    readIdeas: (keys: readonly string[]) => Promise<readonly JiraIssue[]>;
  }): Promise<Map<string, ObjectiveEngineer | null>> {
    const { fieldIds } = props;
    const ownerless = props.epics.filter(
      (epic) =>
        JiraEngineers.read({
          issue: epic,
          fieldId: fieldIds.epic,
          source: 'jira-epic',
        }) === null,
    );
    const ideasByKey = new Map(props.ideas.map((idea) => [idea.key, idea]));
    const standalone = ownerless.filter(
      (epic) => (props.ideaIdsByEpic.get(epic.id) ?? []).length === 0,
    );
    const linkedKeys = [
      ...new Set(
        standalone.flatMap((epic) => JiraEngineers.linkedIdeaKeys(epic)),
      ),
    ].filter((key) => !ideasByKey.has(key));

    if (fieldIds.idea !== undefined && linkedKeys.length > 0) {
      for (const idea of await props.readIdeas(linkedKeys)) {
        ideasByKey.set(idea.key, idea);
      }
    }

    return new Map(
      props.epics.map((epic) => [
        epic.id,
        JiraEpicEngineers.engineerOf({ epic, ideasByKey, ...props }),
      ]),
    );
  }

  private static engineerOf(props: {
    epic: JiraIssue;
    ideasByKey: ReadonlyMap<string, JiraIssue>;
    ideaIdsByEpic: ReadonlyMap<string, readonly string[]>;
    ideas: readonly JiraIssue[];
    fieldIds: JiraEngineerFieldIds;
  }): ObjectiveEngineer | null {
    const { epic, fieldIds } = props;
    const own = JiraEngineers.read({
      issue: epic,
      fieldId: fieldIds.epic,
      source: 'jira-epic',
    });
    if (own !== null) {
      return own;
    }

    const followedIds = props.ideaIdsByEpic.get(epic.id) ?? [];
    const candidates =
      followedIds.length > 0
        ? props.ideas.filter(({ id }) => followedIds.includes(id))
        : JiraEngineers.linkedIdeaKeys(epic).flatMap((key) => {
            const idea = props.ideasByKey.get(key);
            return idea === undefined ? [] : [idea];
          });

    for (const idea of candidates) {
      const engineer = JiraEngineers.read({
        issue: idea,
        fieldId: fieldIds.idea,
        source: 'jira-idea',
      });
      if (engineer !== null) {
        return { ...engineer, inherited: true };
      }
    }
    return null;
  }
}
