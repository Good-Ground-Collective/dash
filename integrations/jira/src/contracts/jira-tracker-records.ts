import {
  type Epic,
  type ExternalRecord,
  type FollowedWorkFieldMapping,
  type Initiative,
  type ObjectiveEngineer,
  type Priority,
  stageMapping,
  type StatusCategory,
  type Ticket,
  type TrackerSnapshot,
  type WorkItemStage,
  type WorkItemState,
} from '@dash/integrations-core';

import { JiraBlockerReader } from '#src/contracts/jira-blocker-reader.ts';
import { JiraMappedFieldReader } from '#src/contracts/jira-mapped-fields/jira-mapped-field-reader.ts';
import { JiraMarkdown } from '#src/contracts/jira-rich-text/jira-markdown.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';

interface SharedFields extends ExternalRecord {
  title: string;
  state: WorkItemState;
  statusName: string;
  stage: WorkItemStage;
  statusCategory: StatusCategory;
  priority: Priority | null;
  dueDate: string | null;
  scopeKey: string;
  labels: string[];
  projectStatus: null;
}

/** Jira issues read as provider-neutral initiatives, epics and tickets. */
export class JiraTrackerRecords {
  static initiative(props: {
    site: string;
    idea: JiraIssue;
    engineer: ObjectiveEngineer | null;
    epics: readonly Epic[];
  }): Initiative {
    const { idea } = props;
    return {
      ...JiraTrackerRecords.shared({ site: props.site, issue: idea }),
      level: 'initiative',
      sandbox: idea.fields.sandbox,
      description: JiraMarkdown.fromDocument(idea.fields.description),
      engineer: props.engineer,
      lastActivityAt: JiraTrackerRecords.latest([
        idea.fields.updated,
        ...props.epics.map(({ lastActivityAt }) => lastActivityAt),
      ]),
    };
  }

  static epic(props: {
    site: string;
    epic: JiraIssue;
    engineer: ObjectiveEngineer | null;
    initiativeIds: readonly string[];
    tickets: readonly Ticket[];
  }): Epic {
    return {
      ...JiraTrackerRecords.shared({ site: props.site, issue: props.epic }),
      level: 'epic',
      sandbox: props.epic.fields.sandbox,
      description: JiraMarkdown.fromDocument(props.epic.fields.description),
      engineer: props.engineer,
      lastActivityAt: JiraTrackerRecords.latest([
        props.epic.fields.updated,
        ...props.tickets.map(({ lastActivityAt }) => lastActivityAt),
      ]),
      initiativeIds: [...props.initiativeIds],
    };
  }

  static ticket(props: {
    site: string;
    issue: JiraIssue;
    epicId: string;
    position: number;
    fieldMapping: FollowedWorkFieldMapping;
  }): Ticket {
    const { issue } = props;
    return {
      ...JiraTrackerRecords.shared({ site: props.site, issue }),
      ...JiraMappedFieldReader.read({ issue, mapping: props.fieldMapping }),
      level: 'ticket',
      sandbox: issue.fields.sandbox,
      lastActivityAt: issue.fields.updated,
      epicId: props.epicId,
      position: props.position,
      assignees:
        issue.fields.assignee === null
          ? []
          : [issue.fields.assignee.displayName],
      blockedByIds: JiraBlockerReader.blockersOf(issue),
    };
  }

  /** What a site that follows nothing reads as. */
  static emptySnapshot(): TrackerSnapshot {
    return {
      initiatives: [],
      epics: [],
      tickets: [],
      activity: [],
      truncated: false,
      droppedKeys: [],
    };
  }

  /** The name of each space the issues are in, by scope key. A space is a Jira project. */
  static scopeNames(props: {
    site: string;
    issues: readonly JiraIssue[];
  }): Record<string, string> {
    return Object.fromEntries(
      props.issues.flatMap((issue) => {
        const { projectName } = issue.fields;
        return projectName === null
          ? []
          : [
              [
                JiraTrackerRecords.scopeKey({ site: props.site, issue }),
                projectName,
              ],
            ];
      }),
    );
  }

  /** Jira's To Do and In Progress are open and only Done is closed, because Dash tracks two states. */
  static state(issue: JiraIssue): WorkItemState {
    return issue.fields.status.statusCategory.key === 'done'
      ? 'closed'
      : 'open';
  }

  /**
   * The status goes through the shared stage mapping with Jira's own status category, so a
   * Verification status reads as Verification and Cancelled as Won't do.
   */
  static stage(issue: JiraIssue): WorkItemStage {
    return stageMapping.stageOf({
      name: issue.fields.status.name,
      category: issue.fields.status.statusCategory.key,
    });
  }

  /** Highest and High are P1, Medium is P2, Low and Lowest are P3. A site's own priority names map to none. */
  static priority(issue: JiraIssue): Priority | null {
    const name = issue.fields.priority?.name.toLowerCase();
    if (name === 'highest' || name === 'high') {
      return 'P1';
    }
    if (name === 'medium') {
      return 'P2';
    }
    if (name === 'low' || name === 'lowest') {
      return 'P3';
    }
    return null;
  }

  private static shared(props: {
    site: string;
    issue: JiraIssue;
  }): SharedFields {
    const { issue } = props;
    return {
      provider: 'jira',
      externalId: issue.id,
      url: `https://${props.site}/browse/${issue.key}`,
      title: issue.fields.summary,
      state: JiraTrackerRecords.state(issue),
      statusName: issue.fields.status.name,
      stage: JiraTrackerRecords.stage(issue),
      statusCategory: issue.fields.status.statusCategory.key,
      priority: JiraTrackerRecords.priority(issue),
      dueDate: issue.fields.dueDate,
      scopeKey: JiraTrackerRecords.scopeKey(props),
      labels: [],
      projectStatus: null,
    };
  }

  /** The mapping of the issue's space, which is its key's prefix. */
  private static scopeKey(props: { site: string; issue: JiraIssue }): string {
    const space = props.issue.key.replace(/-\d+$/u, '');
    return `jira:${props.site.toLowerCase()}/${space}`;
  }

  private static latest(timestamps: readonly string[]): string {
    return timestamps.reduce((latest, timestamp) =>
      Date.parse(timestamp) > Date.parse(latest) ? timestamp : latest,
    );
  }
}
