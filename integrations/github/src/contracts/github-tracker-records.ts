import {
  type Epic,
  type Initiative,
  objectiveDescriptionMaxLength,
  stageMapping,
  type Ticket,
  type TicketActivity,
  type WorkItemStage,
} from '@dash/integrations-core';

import { GithubBoardItem } from '#src/contracts/github-ticket-fields/github-board-item.ts';
import type { GithubItemFields } from '#src/contracts/github-ticket-fields/github-item-field-reading.ts';
import { GithubLifecycleStatus } from '#src/contracts/github-ticket-fields/github-lifecycle-status.ts';
import type {
  GithubEpicIssue,
  GithubEpicItem,
  GithubProject,
  GithubTicketDetail,
  GithubTicketNode,
} from '#src/contracts/github-tracker-response.ts';

/** A ticket's labels, assignees, latest comment, closing pull requests, blocking issues and sandbox mark. */
export type GithubTicketDetailFields = Omit<GithubTicketDetail, 'id'>;

/** A status as Dash keeps it: the tracker's name for it and the stage it falls in. */
interface StatusAndStage {
  statusName: string;
  stage: WorkItemStage;
}

const issueOwnerPattern = /^https?:\/\/[^/]+\/(?<login>[^/]+)\//u;

/** GraphQL nodes read as provider-neutral initiatives, epics, tickets and ticket activity. */
export class GithubTrackerRecords {
  static initiative(props: {
    project: GithubProject;
    epics: readonly Epic[];
  }): Initiative {
    const { project } = props;
    return {
      provider: 'github',
      externalId: project.id,
      url: project.url,
      level: 'initiative',
      description: GithubTrackerRecords.description([
        project.readme,
        project.shortDescription,
      ]),
      engineer: null,
      title: project.title,
      state: project.closed ? 'closed' : 'open',
      ...GithubTrackerRecords.statusOf({
        state: project.closed ? 'closed' : 'open',
        stateReason: null,
        projectStatus: null,
      }),
      priority: null,
      dueDate: project.targetDate,
      statusCategory: null,
      scopeKey: null,
      labels: [],
      projectStatus: null,
      sandbox: project.sandbox,
      lastActivityAt: GithubTrackerRecords.latest([
        project.updatedAt,
        ...props.epics.map(({ lastActivityAt }) => lastActivityAt),
      ]),
    };
  }

  /** Priority and Target date come from the Project item; a `P1`–`P3` label stands in for a missing Priority. */
  static epic(props: {
    item: GithubEpicItem;
    issue: GithubEpicIssue;
    initiativeId: string;
  }): Epic {
    const { item, issue } = props;
    return {
      provider: 'github',
      externalId: issue.id,
      url: issue.url,
      level: 'epic',
      description: GithubTrackerRecords.description([issue.body]),
      engineer: GithubTrackerRecords.engineerOf(issue),
      title: issue.title,
      state: issue.state,
      ...GithubTrackerRecords.statusOf({
        state: issue.state,
        stateReason: issue.stateReason,
        projectStatus: item.status,
      }),
      priority: item.priority ?? issue.labels.priority,
      dueDate: item.targetDate,
      statusCategory: null,
      scopeKey: GithubTrackerRecords.scopeKeyOf(issue),
      labels: issue.labels.names,
      projectStatus: item.status,
      sandbox: issue.sandbox,
      lastActivityAt: GithubTrackerRecords.latest([
        issue.updatedAt,
        ...issue.subIssues.nodes.map(({ updatedAt }) => updatedAt),
      ]),
      initiativeIds: [props.initiativeId],
    };
  }

  /**
   * `itemFields` is what the ticket's item in the epic's first Project says under the mapped
   * fields. Without a mapped priority field there, the `P1`–`P3` label stands.
   */
  static ticket(props: {
    node: GithubTicketNode;
    detail: GithubTicketDetailFields;
    epicId: string;
    position: number;
    projectId: string;
    itemFields?: GithubItemFields | undefined;
  }): Ticket {
    const { node, detail } = props;
    const boardItem = GithubBoardItem.of({
      items: detail.projectItems,
      projectId: props.projectId,
    });
    const boardStatus = boardItem?.status ?? null;
    const mapped = props.itemFields?.priority ?? null;
    const displayedStatus =
      node.state === 'open'
        ? GithubLifecycleStatus.furthest({
            projectStatus: boardStatus,
            statusLabels: detail.labels.statusLabels,
          })
        : boardStatus;
    return {
      provider: 'github',
      externalId: node.id,
      url: node.url,
      level: 'ticket',
      title: node.title,
      state: node.state,
      ...GithubTrackerRecords.statusOf({
        state: node.state,
        stateReason: node.stateReason,
        projectStatus: displayedStatus,
      }),
      priority: mapped === null ? detail.labels.priority : null,
      ...(mapped !== null && {
        priorityRaw: mapped.raw,
        priorityFieldId: mapped.field,
      }),
      dueDate: props.itemFields?.dueDate ?? null,
      statusCategory: null,
      scopeKey: GithubTrackerRecords.scopeKeyOf(node),
      labels: detail.labels.names,
      projectStatus: boardStatus,
      sandbox: detail.sandbox,
      lastActivityAt: GithubTrackerRecords.latest([
        node.updatedAt,
        ...(boardItem === undefined ? [] : [boardItem.updatedAt]),
      ]),
      epicId: props.epicId,
      position: props.position,
      assignees: detail.assignees,
      blockedByIds: detail.blockedBy,
    };
  }

  /**
   * An open issue shows its Project's Status option, or “Open” when it has none. A closed issue
   * is Done, or Won't do when GitHub closed it as not planned or a duplicate, and keeps its
   * Project's Status name only when that name is itself a finished one.
   */
  static statusOf(props: {
    state: 'open' | 'closed';
    stateReason: string | null;
    projectStatus: string | null;
  }): StatusAndStage {
    const { projectStatus } = props;
    if (props.state === 'open') {
      const name = projectStatus ?? 'Open';
      return {
        statusName: name,
        stage: stageMapping.stageOf({ name, category: null }),
      };
    }

    const reason = props.stateReason?.toUpperCase();
    const closedName =
      reason === 'NOT_PLANNED'
        ? 'Not planned'
        : reason === 'DUPLICATE'
          ? 'Duplicate'
          : 'Done';
    const closedStage = stageMapping.stageOf({
      name: closedName,
      category: 'done',
    });
    const projectStage =
      projectStatus === null
        ? null
        : stageMapping.stageOf({ name: projectStatus, category: null });
    const keepsProjectStatus =
      projectStatus !== null && projectStage === closedStage;
    return {
      statusName: keepsProjectStatus ? projectStatus : closedName,
      stage: closedStage,
    };
  }

  /** The newest closing, merged pull request and comment on a ticket. */
  static activity(props: {
    node: GithubTicketNode;
    detail: GithubTicketDetailFields;
  }): TicketActivity[] {
    const { node, detail } = props;
    const activity: TicketActivity[] = [];
    if (node.state === 'closed' && node.closedAt !== null) {
      activity.push({
        ticketId: node.id,
        kind: 'ticket_closed',
        occurredAt: node.closedAt,
        actor: null,
        url: node.url,
      });
    }

    const merged = (detail.closedByPullRequestsReferences?.nodes ?? [])
      .flatMap(({ mergedAt, ...pull }) =>
        mergedAt === null ? [] : [{ ...pull, mergedAt }],
      )
      .toSorted(
        (left, right) => Date.parse(right.mergedAt) - Date.parse(left.mergedAt),
      )
      .at(0);
    if (merged !== undefined) {
      activity.push({
        ticketId: node.id,
        kind: 'pull_request_merged',
        occurredAt: merged.mergedAt,
        actor: merged.author,
        url: merged.url,
      });
    }

    const comment = detail.comments.nodes.at(-1);
    if (comment !== undefined) {
      activity.push({
        ticketId: node.id,
        kind: 'commented',
        occurredAt: comment.createdAt,
        actor: comment.author,
        url: comment.url,
      });
    }
    return activity;
  }

  /**
   * The repository owner's mapping, read from the issue's address when GitHub names
   * no repository.
   */
  private static scopeKeyOf(issue: GithubTicketNode): string | null {
    const owner =
      issue.repository?.owner.login ??
      issueOwnerPattern.exec(issue.url)?.groups?.['login'];
    return owner === undefined ? null : `github:${owner.toLowerCase()}`;
  }

  /** The first assignee, named by display name or else login. */
  private static engineerOf(issue: GithubEpicIssue): Epic['engineer'] {
    const [assignee] = issue.assignees;
    if (assignee === undefined) {
      return null;
    }
    const name = assignee.name?.trim();
    return {
      name: name === undefined || name === '' ? assignee.login : name,
      avatarUrl: assignee.avatarUrl,
      source: 'github-assignee',
      inherited: false,
    };
  }

  /** The first text that is not blank, cut to the description limit; null when every text is missing or blank. */
  private static description(texts: readonly (string | null)[]): string | null {
    const text = texts.find(
      (candidate): candidate is string =>
        candidate !== null && candidate.trim() !== '',
    );
    return text === undefined ? null : GithubTrackerRecords.truncated(text);
  }

  /** Cut to the description limit without leaving half of a surrogate pair at the end. */
  private static truncated(text: string): string {
    const cut = text.slice(0, objectiveDescriptionMaxLength);
    const last = cut.charCodeAt(cut.length - 1);
    return cut.length < text.length && last >= 0xd800 && last <= 0xdbff
      ? cut.slice(0, -1)
      : cut;
  }

  private static latest(timestamps: readonly string[]): string {
    return timestamps.reduce((latest, timestamp) =>
      Date.parse(timestamp) > Date.parse(latest) ? timestamp : latest,
    );
  }
}
