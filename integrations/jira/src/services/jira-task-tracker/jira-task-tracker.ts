import type {
  Epic,
  FollowedWorkFieldMapping,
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
  JiraEngineerReader,
} from '#src/contracts/jira-engineer-reader.ts';
import { JiraMappedFieldReader } from '#src/contracts/jira-mapped-fields/jira-mapped-field-reader.ts';
import { JiraObjectiveSearchFields } from '#src/contracts/jira-objective-search-fields.ts';
import {
  jiraIssueKeySchema,
  JiraSearchQueries,
} from '#src/contracts/jira-search-queries.ts';
import type { JiraIssue } from '#src/contracts/jira-search-response.ts';
import { JiraTrackerRecords } from '#src/contracts/jira-tracker-records.ts';
import {
  HttpJiraFieldLookup,
  type JiraFieldLookup,
} from '#src/services/jira-field-lookup/jira-field-lookup.ts';
import { JiraEpicEngineers } from '#src/services/jira-task-tracker/jira-epic-engineers.ts';
import { JiraKeySearch } from '#src/services/jira-task-tracker/jira-key-search.ts';
import {
  HttpJiraSearch,
  type JiraSearch,
  type JiraSearchResult,
} from '#src/services/jira-search/jira-search.ts';

const keyBatchSize = 50;
const ideaIssueType = 'idea';

const jiraTaskTrackerPropsSchema = jiraConnectionPropsSchema.and(
  z.object({
    followedKeys: z
      .array(jiraIssueKeySchema)
      .describe(
        'Keys of the ideas or epics the caller follows. Only these, what links to them and their children are read.',
      ),
    fieldMapping: z
      .object({
        bySpace: z.record(
          z.string(),
          z.object({
            priorityFieldId: z.string().min(1).optional(),
            dueDateFieldId: z.string().min(1).nullish(),
          }),
        ),
      })
      .default({ bySpace: {} })
      .describe(
        'The fields each space’s tickets take priority and due date from. Epics and ideas always use Jira’s own.',
      ),
  }),
);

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
 * account are not used: the site and login come from construction. Each search
 * follows its pages up to a cap, and a search the cap cut short marks the snapshot truncated.
 * Read-only.
 */
export class JiraTaskTracker implements TaskTracker {
  private lastDroppedKeys: readonly string[] = [];
  private readonly site: string;
  private readonly followedKeys: readonly string[];
  private readonly fieldMapping: FollowedWorkFieldMapping;
  private readonly jira: JiraSearch;
  private readonly fieldLookup: JiraFieldLookup;

  constructor(props: z.input<typeof jiraTaskTrackerPropsSchema>) {
    const valid = jiraTaskTrackerPropsSchema.parse(props);
    this.site = valid.site;
    this.followedKeys = valid.followedKeys;
    this.fieldMapping = valid.fieldMapping;
    this.jira = new HttpJiraSearch(props);
    this.fieldLookup = new HttpJiraFieldLookup(props);
  }

  /** The followed keys the most recent successful read skipped. Replaced whole when a read completes, so it is never a partial list. */
  get droppedKeys(): readonly string[] {
    return this.lastDroppedKeys;
  }

  async read(): Promise<TrackerSnapshot> {
    const dropped: string[] = [];
    if (this.followedKeys.length === 0) {
      this.lastDroppedKeys = dropped;
      return JiraTrackerRecords.emptySnapshot();
    }

    const fieldIds = await this.fieldLookup.engineerFields();
    const searchFields = JiraObjectiveSearchFields.of(fieldIds);

    const followed = await JiraKeySearch.search({
      jira: this.jira,
      keys: this.followedKeys,
      fields: searchFields,
      dropped,
    });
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
    await this.readIdeaEpics({ ideas, gathered, fields: searchFields });

    const children = await this.readChildren(gathered);
    const tickets = JiraTaskTracker.tickets({
      site: this.site,
      children,
      fieldMapping: this.fieldMapping,
    });
    const { engineers, truncated } = await JiraEpicEngineers.resolve({
      epics: [...gathered.epics.values()],
      ideaIdsByEpic: gathered.ideaIdsByEpic,
      ideas,
      fieldIds,
      readIdeas: (keys) => this.readUnfollowedIdeas({ keys, searchFields }),
    });
    gathered.truncated ||= truncated;
    const epics = this.epics({ gathered, tickets, engineers });

    this.lastDroppedKeys = dropped;
    return {
      initiatives: this.initiatives({ ideas, epics, fieldIds }),
      epics,
      tickets,
      activity: [],
      truncated: gathered.truncated,
      droppedKeys: dropped,
      scopeNames: JiraTrackerRecords.scopeNames({
        site: this.site,
        issues: [
          ...ideas,
          ...gathered.epics.values(),
          ...[...children.values()].flat(),
        ],
      }),
    };
  }

  private readUnfollowedIdeas(props: {
    keys: readonly string[];
    searchFields: readonly string[];
  }): Promise<JiraSearchResult> {
    return JiraKeySearch.search({
      jira: this.jira,
      keys: props.keys,
      fields: props.searchFields,
      dropped: [],
    });
  }

  private async readIdeaEpics(props: {
    ideas: readonly JiraIssue[];
    gathered: EpicGathering;
    fields: readonly string[];
  }): Promise<void> {
    const { gathered } = props;
    for (const idea of props.ideas) {
      const linked = await this.jira.search(
        JiraSearchQueries.implementedBy(idea.key),
        { extraFields: props.fields },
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

  private async readChildren(
    gathered: EpicGathering,
  ): Promise<Map<string, JiraIssue[]>> {
    const children = new Map<string, JiraIssue[]>();
    const epicKeys = [...gathered.epics.values()].map(({ key }) => key);

    for (let from = 0; from < epicKeys.length; from += keyBatchSize) {
      const found = await this.jira.search(
        JiraSearchQueries.childrenOf(epicKeys.slice(from, from + keyBatchSize)),
        {
          marksOnly: true,
          extraFields: [
            'description',
            'issuelinks',
            ...JiraMappedFieldReader.searchFields(this.fieldMapping),
          ],
        },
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
        engineer: JiraEngineerReader.read({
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
    fieldMapping: FollowedWorkFieldMapping;
  }): Ticket[] {
    return [...props.children].flatMap(([epicId, issues]) =>
      issues.map((issue, position) =>
        JiraTrackerRecords.ticket({
          site: props.site,
          issue,
          epicId,
          position,
          fieldMapping: props.fieldMapping,
        }),
      ),
    );
  }

  private static isIdea(issue: JiraIssue): boolean {
    return issue.fields.issueType.name.toLowerCase() === ideaIssueType;
  }
}
