import type { ObjectiveEngineer } from '@dash/integrations-core';

import type { JiraIssue } from '#src/contracts/jira-search-response.ts';

const ideaIssueType = 'idea';
const polarisLinkType = 'Polaris work item link';

/** The custom field ids that hold an engineer. A name Jira does not hold exactly once has no id. */
export interface JiraEngineerFieldIds {
  idea: string | undefined;
  epic: string | undefined;
}

/** Reads the engineer of an idea or an epic from a custom field. */
export class JiraEngineerReader {
  /** Null when the field is unknown, empty or not a user. */
  static read(props: {
    issue: JiraIssue;
    fieldId: string | undefined;
    source: 'jira-epic' | 'jira-idea';
  }): ObjectiveEngineer | null {
    if (props.fieldId === undefined) {
      return null;
    }
    const value = props.issue.fields.userFields[props.fieldId];
    const user = Array.isArray(value) ? value[0] : value;
    if (user === undefined || user === null) {
      return null;
    }
    return {
      name: user.displayName,
      avatarUrl: user.avatarUrl,
      source: props.source,
      inherited: false,
    };
  }

  /** Keys of the ideas an epic is linked to by a "Polaris work item link". */
  static linkedIdeaKeys(epic: JiraIssue): string[] {
    return epic.fields.issueLinks
      .filter(({ type }) => type.name === polarisLinkType)
      .flatMap(({ inwardIssue, outwardIssue }) => [inwardIssue, outwardIssue])
      .filter((linked) => linked !== undefined)
      .filter(
        ({ fields }) => fields.issueType.name.toLowerCase() === ideaIssueType,
      )
      .map(({ key }) => key);
  }
}
