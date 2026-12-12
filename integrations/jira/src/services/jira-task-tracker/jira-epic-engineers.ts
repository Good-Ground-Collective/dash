import type { ObjectiveEngineer } from '@dash/integrations-core';

import {
  type JiraEngineerFieldIds,
  JiraEngineerReader,
} from '#src/contracts/jira-engineer-reader.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import type { JiraSearchResult } from '#src/services/jira-search/jira-search.ts';

/** Decides each epic's engineer: its own Assigned Engineer, else the Engineer of its idea, marked inherited. */
export class JiraEpicEngineers {
  /**
   * `ideas` are the followed ideas. An epic with no idea among them is looked up through
   * its issue links, and those ideas are read with `readIdeas` in one call. `truncated` is
   * true when that read was cut short by the page cap.
   */
  static async resolve(props: {
    epics: readonly JiraIssue[];
    ideaIdsByEpic: ReadonlyMap<string, readonly string[]>;
    ideas: readonly JiraIssue[];
    fieldIds: JiraEngineerFieldIds;
    readIdeas: (keys: readonly string[]) => Promise<JiraSearchResult>;
  }): Promise<{
    engineers: Map<string, ObjectiveEngineer | null>;
    truncated: boolean;
  }> {
    const { fieldIds } = props;
    const ownerless = props.epics.filter(
      (epic) =>
        JiraEngineerReader.read({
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
        standalone.flatMap((epic) => JiraEngineerReader.linkedIdeaKeys(epic)),
      ),
    ].filter((key) => !ideasByKey.has(key));

    let truncated = false;
    if (fieldIds.idea !== undefined && linkedKeys.length > 0) {
      const found = await props.readIdeas(linkedKeys);
      truncated = found.truncated;
      for (const idea of found.issues) {
        ideasByKey.set(idea.key, idea);
      }
    }

    return {
      engineers: new Map(
        props.epics.map((epic) => [
          epic.id,
          JiraEpicEngineers.engineerOf({ epic, ideasByKey, ...props }),
        ]),
      ),
      truncated,
    };
  }

  private static engineerOf(props: {
    epic: JiraIssue;
    ideasByKey: ReadonlyMap<string, JiraIssue>;
    ideaIdsByEpic: ReadonlyMap<string, readonly string[]>;
    ideas: readonly JiraIssue[];
    fieldIds: JiraEngineerFieldIds;
  }): ObjectiveEngineer | null {
    const { epic, fieldIds } = props;
    const own = JiraEngineerReader.read({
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
        : JiraEngineerReader.linkedIdeaKeys(epic).flatMap((key) => {
            const idea = props.ideasByKey.get(key);
            return idea === undefined ? [] : [idea];
          });

    for (const idea of candidates) {
      const engineer = JiraEngineerReader.read({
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
