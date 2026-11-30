import type {
  Epic,
  Initiative,
  TaskTracker,
  Ticket,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  jiraIssueKeySchema,
  JiraSearchQueries,
} from '#src/contracts/jira-search-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import { JiraTrackerRecords } from '#src/contracts/jira-tracker-records.ts';
import {
  HttpJiraSearch,
  jiraFetchSchema,
  type JiraSearch,
  jiraSiteSchema,
} from '#src/services/jira-search/jira-search.ts';

const epicBatchSize = 50;
const ideaIssueType = 'idea';

const jiraTaskTrackerPropsSchema = z.object({
  site: jiraSiteSchema,
  email: z.email(),
  token: z.string().min(1),
  followedKeys: z
    .array(jiraIssueKeySchema)
    .describe(
      'Keys of the ideas or epics the caller follows. Only these, what links to them and their children are read.',
    ),
  fetch: jiraFetchSchema,
});

interface ReadEpics {
  epics: Map<string, JiraIssue>;
  ideaKeysByEpic: Map<string, string[]>;
  truncated: boolean;
}

/**
 * Reads followed Jira ideas (Jira Product Discovery issues of type Idea) as initiatives,
 * the epics each idea is implemented by as epics, and every epic's children as tickets.
 * A followed key that isn't an idea is read as an epic with no initiative. Ideas are
 * found by issue type, so the caller passes one list of keys. The query's installation and
 * account are not used: the site and credentials come from construction. Each search
 * follows its pages up to a cap, and a search the cap cut short marks the snapshot truncated.
 * Read-only.
 */
export class JiraTaskTracker implements TaskTracker {
  private readonly site: string;
  private readonly followedKeys: readonly string[];
  private readonly jira: JiraSearch;

  constructor(props: z.input<typeof jiraTaskTrackerPropsSchema>) {
    const valid = jiraTaskTrackerPropsSchema.parse(props);
    this.site = valid.site;
    this.followedKeys = valid.followedKeys;
    this.jira = new HttpJiraSearch(valid);
  }

  async read(): Promise<TrackerSnapshot> {
    if (this.followedKeys.length === 0) {
      return {
        initiatives: [],
        epics: [],
        tickets: [],
        activity: [],
        truncated: false,
      };
    }

    const followed = await this.jira.search(
      JiraSearchQueries.byKeys(this.followedKeys),
    );
    const ideas = followed.issues.filter(JiraTaskTracker.isIdea);
    const read: ReadEpics = {
      epics: new Map(
        followed.issues
          .filter((issue) => !JiraTaskTracker.isIdea(issue))
          .map((epic) => [epic.key, epic]),
      ),
      ideaKeysByEpic: new Map(),
      truncated: followed.truncated,
    };
    await this.readIdeaEpics({ ideas, read });

    const tickets = JiraTaskTracker.tickets({
      site: this.site,
      children: await this.readChildren(read),
    });
    const epics = this.epics({ read, tickets });

    return {
      initiatives: this.initiatives({ ideas, epics }),
      epics,
      tickets,
      activity: [],
      truncated: read.truncated,
    };
  }

  private async readIdeaEpics(props: {
    ideas: readonly JiraIssue[];
    read: ReadEpics;
  }): Promise<void> {
    const { read } = props;
    for (const idea of props.ideas) {
      const linked = await this.jira.search(
        JiraSearchQueries.implementedBy(idea.key),
      );
      read.truncated ||= linked.truncated;

      for (const epic of linked.issues) {
        read.epics.set(epic.key, epic);
        read.ideaKeysByEpic.set(epic.key, [
          ...(read.ideaKeysByEpic.get(epic.key) ?? []),
          idea.key,
        ]);
      }
    }
  }

  private async readChildren(
    read: ReadEpics,
  ): Promise<Map<string, JiraIssue[]>> {
    const children = new Map<string, JiraIssue[]>();
    const epicKeys = [...read.epics.keys()];

    for (let from = 0; from < epicKeys.length; from += epicBatchSize) {
      const found = await this.jira.search(
        JiraSearchQueries.childrenOf(
          epicKeys.slice(from, from + epicBatchSize),
        ),
      );
      read.truncated ||= found.truncated;

      for (const issue of found.issues) {
        const parentKey = issue.fields.parent?.key;
        if (parentKey !== undefined) {
          children.set(parentKey, [...(children.get(parentKey) ?? []), issue]);
        }
      }
    }
    return children;
  }

  private epics(props: {
    read: ReadEpics;
    tickets: readonly Ticket[];
  }): Epic[] {
    return [...props.read.epics.values()].map((epic) =>
      JiraTrackerRecords.epic({
        site: this.site,
        epic,
        initiativeIds: props.read.ideaKeysByEpic.get(epic.key) ?? [],
        tickets: props.tickets.filter(({ epicId }) => epicId === epic.key),
      }),
    );
  }

  private initiatives(props: {
    ideas: readonly JiraIssue[];
    epics: readonly Epic[];
  }): Initiative[] {
    return props.ideas.map((idea) =>
      JiraTrackerRecords.initiative({
        site: this.site,
        idea,
        epics: props.epics.filter(({ initiativeIds }) =>
          initiativeIds.includes(idea.key),
        ),
      }),
    );
  }

  private static tickets(props: {
    site: string;
    children: ReadonlyMap<string, readonly JiraIssue[]>;
  }): Ticket[] {
    return [...props.children].flatMap(([epicId, issues]) =>
      issues.map((issue, position) =>
        JiraTrackerRecords.ticket({
          site: props.site,
          issue,
          epicId,
          position,
        }),
      ),
    );
  }

  private static isIdea(issue: JiraIssue): boolean {
    return issue.fields.issuetype.name.toLowerCase() === ideaIssueType;
  }
}
