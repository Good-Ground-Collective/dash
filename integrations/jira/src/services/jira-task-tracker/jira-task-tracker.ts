import type {
  Epic,
  Initiative,
  ObjectiveEngineer,
  TaskTracker,
  Ticket,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { jiraConnectionPropsSchema } from '#src/contracts/jira-connection.ts';
import {
  type JiraEngineerFieldIds,
  JiraEngineers,
} from '#src/contracts/jira-engineers.ts';
import {
  jiraIssueKeySchema,
  JiraSearchQueries,
} from '#src/contracts/jira-search-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import { JiraTrackerRecords } from '#src/contracts/jira-tracker-records.ts';
import { JiraRequestFailedError } from '#src/errors.ts';
import { JiraFieldLookup } from '#src/services/jira-field-lookup/jira-field-lookup.ts';
import { JiraEpicEngineers } from '#src/services/jira-task-tracker/jira-epic-engineers.ts';
import { JiraMissingKeys } from '#src/services/jira-task-tracker/jira-missing-keys.ts';
import {
  HttpJiraSearch,
  type JiraSearch,
  type JiraSearchResult,
} from '#src/services/jira-search/jira-search.ts';

const keyBatchSize = 50;
const ideaIssueType = 'idea';

const jiraTaskTrackerPropsSchema = jiraConnectionPropsSchema.extend({
  followedKeys: z
    .array(jiraIssueKeySchema)
    .describe(
      'Keys of the ideas or epics the caller follows. Only these, what links to them and their children are read.',
    ),
});

interface EpicGathering {
  epics: Map<string, JiraIssue>;
  ideaIdsByEpic: Map<string, string[]>;
  truncated: boolean;
}

/**
 * Reads followed Jira ideas (Jira Product Discovery issues of type Idea) as initiatives,
 * the epics each idea is implemented by as epics, and every epic's children as tickets.
 * A followed key that isn't an idea is read as an epic with no initiative. A followed key
 * Jira says does not exist, or the account cannot see, is skipped and listed in
 * `droppedKeys`, on the tracker and on the snapshot, instead of failing the read. Records are identified by Jira's issue id,
 * which survives renames and moves; keys only build links and queries. Ideas are
 * found by issue type, so the caller passes one list of keys. The query's installation and
 * account are not used: the site and credentials come from construction. Each search
 * follows its pages up to a cap, and a search the cap cut short marks the snapshot truncated.
 * Read-only.
 */
export class JiraTaskTracker implements TaskTracker {
  private lastDroppedKeys: readonly string[] = [];
  private readonly site: string;
  private readonly followedKeys: readonly string[];
  private readonly jira: JiraSearch;
  private readonly fieldLookup: JiraFieldLookup;
  private extraFields: readonly string[] = [];

  constructor(props: z.input<typeof jiraTaskTrackerPropsSchema>) {
    const valid = jiraTaskTrackerPropsSchema.parse(props);
    this.site = valid.site;
    this.followedKeys = valid.followedKeys;
    this.jira = new HttpJiraSearch(valid);
    this.fieldLookup = new JiraFieldLookup(valid);
  }

  /** The followed keys the most recent successful read skipped. Replaced whole when a read completes, so it is never a partial list. */
  get droppedKeys(): readonly string[] {
    return this.lastDroppedKeys;
  }

  async read(): Promise<TrackerSnapshot> {
    const dropped: string[] = [];
    if (this.followedKeys.length === 0) {
      this.lastDroppedKeys = dropped;
      return {
        initiatives: [],
        epics: [],
        tickets: [],
        activity: [],
        truncated: false,
        droppedKeys: [],
      };
    }

    const fieldIds = await this.fieldLookup.engineerFields();
    this.extraFields = JiraEngineers.requestedFields(fieldIds);

    const followed = await this.searchFollowed(dropped);
    const ideas = followed.issues.filter(JiraTaskTracker.isIdea);
    const gathered: EpicGathering = {
      epics: new Map(
        followed.issues
          .filter((issue) => !JiraTaskTracker.isIdea(issue))
          .map((epic) => [epic.id, epic]),
      ),
      ideaIdsByEpic: new Map(),
      truncated: followed.truncated,
    };
    await this.readIdeaEpics({ ideas, gathered });

    const tickets = JiraTaskTracker.tickets({
      site: this.site,
      children: await this.readChildren(gathered),
    });
    const engineers = await JiraEpicEngineers.resolve({
      epics: [...gathered.epics.values()],
      ideaIdsByEpic: gathered.ideaIdsByEpic,
      ideas,
      fieldIds,
      readIdeas: (keys) => this.readIdeas({ keys, gathered }),
    });
    const epics = this.epics({ gathered, tickets, engineers });

    this.lastDroppedKeys = dropped;
    return {
      initiatives: this.initiatives({ ideas, epics, fieldIds }),
      epics,
      tickets,
      activity: [],
      truncated: gathered.truncated,
      droppedKeys: dropped,
    };
  }

  private async searchFollowed(dropped: string[]): Promise<JiraSearchResult> {
    const issues = new Map<string, JiraIssue>();
    let truncated = false;

    for (let from = 0; from < this.followedKeys.length; from += keyBatchSize) {
      const found = await this.searchKeys({
        keys: this.followedKeys.slice(from, from + keyBatchSize),
        dropped,
      });
      truncated ||= found.truncated;
      for (const issue of found.issues) {
        issues.set(issue.id, issue);
      }
    }
    return { issues: [...issues.values()], truncated };
  }

  private async searchKeys(props: {
    keys: readonly string[];
    dropped: string[];
  }): Promise<JiraSearchResult> {
    const { keys, dropped } = props;
    if (keys.length === 0) {
      return { issues: [], truncated: false };
    }
    try {
      return await this.jira.search(JiraSearchQueries.byKeys(keys), {
        extraFields: this.extraFields,
      });
    } catch (error) {
      const missing =
        error instanceof JiraRequestFailedError && error.status === 400
          ? JiraMissingKeys.among({ messages: error.messages, keys })
          : [];
      if (missing.length === 0) {
        throw error;
      }
      dropped.push(...missing);
      return this.searchKeys({
        keys: keys.filter((key) => !missing.includes(key)),
        dropped,
      });
    }
  }

  private async readIdeaEpics(props: {
    ideas: readonly JiraIssue[];
    gathered: EpicGathering;
  }): Promise<void> {
    const { gathered } = props;
    for (const idea of props.ideas) {
      const linked = await this.jira.search(
        JiraSearchQueries.implementedBy(idea.key),
        { extraFields: this.extraFields },
      );
      gathered.truncated ||= linked.truncated;

      for (const epic of linked.issues) {
        gathered.epics.set(epic.id, epic);
        gathered.ideaIdsByEpic.set(epic.id, [
          ...(gathered.ideaIdsByEpic.get(epic.id) ?? []),
          idea.id,
        ]);
      }
    }
  }

  private async readIdeas(props: {
    keys: readonly string[];
    gathered: EpicGathering;
  }): Promise<JiraIssue[]> {
    const ideas: JiraIssue[] = [];
    for (let from = 0; from < props.keys.length; from += keyBatchSize) {
      const found = await this.searchKeys({
        keys: props.keys.slice(from, from + keyBatchSize),
        dropped: [],
      });
      props.gathered.truncated ||= found.truncated;
      ideas.push(...found.issues);
    }
    return ideas;
  }

  private async readChildren(
    gathered: EpicGathering,
  ): Promise<Map<string, JiraIssue[]>> {
    const children = new Map<string, JiraIssue[]>();
    const epicKeys = [...gathered.epics.values()].map(({ key }) => key);

    for (let from = 0; from < epicKeys.length; from += keyBatchSize) {
      const found = await this.jira.search(
        JiraSearchQueries.childrenOf(epicKeys.slice(from, from + keyBatchSize)),
      );
      gathered.truncated ||= found.truncated;

      for (const issue of found.issues) {
        const parentId = issue.fields.parent?.id;
        if (parentId !== undefined) {
          children.set(parentId, [...(children.get(parentId) ?? []), issue]);
        }
      }
    }
    return children;
  }

  private epics(props: {
    gathered: EpicGathering;
    tickets: readonly Ticket[];
    engineers: ReadonlyMap<string, ObjectiveEngineer | null>;
  }): Epic[] {
    return [...props.gathered.epics.values()].map((epic) =>
      JiraTrackerRecords.epic({
        site: this.site,
        epic,
        engineer: props.engineers.get(epic.id) ?? null,
        initiativeIds: props.gathered.ideaIdsByEpic.get(epic.id) ?? [],
        tickets: props.tickets.filter(({ epicId }) => epicId === epic.id),
      }),
    );
  }

  private initiatives(props: {
    ideas: readonly JiraIssue[];
    epics: readonly Epic[];
    fieldIds: JiraEngineerFieldIds;
  }): Initiative[] {
    return props.ideas.map((idea) =>
      JiraTrackerRecords.initiative({
        site: this.site,
        idea,
        engineer: JiraEngineers.read({
          issue: idea,
          fieldId: props.fieldIds.idea,
          source: 'jira-idea',
        }),
        epics: props.epics.filter(({ initiativeIds }) =>
          initiativeIds.includes(idea.id),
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
    return issue.fields.issueType.name.toLowerCase() === ideaIssueType;
  }
}
