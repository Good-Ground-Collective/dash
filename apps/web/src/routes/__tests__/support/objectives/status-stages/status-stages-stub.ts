import { z } from 'zod';
import { StatusStagesRestaging } from '#support/objectives/status-stages/status-stages-restaging.ts';
import { JiraObjectivesItems } from '#support/objectives/jira-objectives-items.ts';
import {
  acmeConnectionId,
  jiraConnectionId,
  ObjectivesItems,
} from '#support/objectives/objectives-items.ts';
import type {
  StubObjective,
  StubStage,
  StubTask,
  TaskRestager,
} from '#support/objectives/stub-objective-types.ts';

const stageSchema = z.enum([
  'todo',
  'doing',
  'review',
  'verification',
  'done',
  'wont_do',
]);

const targetSchema = z.object({
  connectionId: z.string().min(1),
  scopeNodeId: z.string(),
  statusName: z.string().min(1),
});

const changeSchema = targetSchema.extend({ stage: stageSchema });

/** A Jira site or GitHub Project whose tasks the stub has “seen” statuses on. */
export interface StubStatusSource {
  connectionId: string;
  provider: string;
  scopeNodeId: string;
  title: string;
  account: string;
  tasks: StubTask[];
}

interface StubJson {
  status: number;
  body: object;
}

const path = '/objectives/status-stages';

/**
 * Mission Control’s `GET`, `PUT` and `DELETE /objectives/status-stages` for the objectives
 * stub. The statuses are those of the open tasks in the sources the objectives stub shows, each
 * with the stage the task carries by default. A change keeps the person’s stage per
 * connection, Project and status name, tells browsers with the `objectives.synced` live event
 * as Mission Control does, and shows in the tasks and epic progress the objectives stub sends.
 */
export class StatusStagesStub {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private chosen = new Map<string, StubStage>();
  private failing = false;
  private failingList = false;

  constructor(props: {
    publish: (frame: { type: string; data: object }) => void;
  }) {
    this.publish = props.publish;
  }

  reset(): void {
    this.chosen = new Map();
    this.failing = false;
    this.failingList = false;
  }

  /**
   * `POST /objectives/__stub/fail-status-change` makes the next change or reset answer 500 and save
   * nothing, and `POST /objectives/__stub/fail-status-list` makes the next list read answer 500.
   */
  hook(url: URL): StubJson | null {
    if (url.pathname === '/objectives/__stub/fail-status-list') {
      this.failingList = true;
      return { status: 200, body: { failing: true } };
    }
    if (url.pathname !== '/objectives/__stub/fail-status-change') {
      return null;
    }
    this.failing = true;
    return { status: 200, body: { failing: true } };
  }

  /** The stage the person chose for a status of the source, or the stage the task already has. */
  restager(props: { connectionId: string; scopeNodeId: string }): TaskRestager {
    return ({ statusName, stage }) =>
      this.chosen.get(StatusStagesStub.key({ ...props, statusName })) ?? stage;
  }

  /** The restager for the Jira site or GitHub Project an initiative sits in. */
  restagerOf(initiative: StubObjective): TaskRestager {
    return this.restager({
      connectionId:
        initiative.provider === 'jira' ? jiraConnectionId : acmeConnectionId,
      scopeNodeId: initiative.provider === 'jira' ? '' : initiative.id,
    });
  }

  answer(props: {
    method: string;
    url: URL;
    body: string;
    sources: readonly StubStatusSource[];
  }): StubJson {
    if (props.method !== 'GET' && this.failing) {
      this.failing = false;
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }
    if (props.method === 'PUT') {
      const change = changeSchema.parse(JSON.parse(props.body || '{}'));
      return this.change({ ...change, sources: props.sources });
    }
    if (props.method === 'DELETE') {
      const target = targetSchema.parse(
        Object.fromEntries(props.url.searchParams),
      );
      return this.change({ ...target, stage: null, sources: props.sources });
    }
    if (this.failingList) {
      this.failingList = false;
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }
    return { status: 200, body: this.lists(props.sources) };
  }

  private change(props: {
    connectionId: string;
    scopeNodeId: string;
    statusName: string;
    stage: StubStage | null;
    sources: readonly StubStatusSource[];
  }): StubJson {
    const source = props.sources.find(
      ({ connectionId, scopeNodeId }) =>
        connectionId === props.connectionId &&
        scopeNodeId === props.scopeNodeId,
    );
    if (
      source === undefined ||
      !StatusStagesStub.statuses(source).has(props.statusName)
    ) {
      return { status: 404, body: { code: 'STATUS_NOT_FOUND' } };
    }

    const key = StatusStagesStub.key(props);
    if (props.stage === null) {
      this.chosen.delete(key);
    } else {
      this.chosen.set(key, props.stage);
    }
    this.publish({
      type: 'objectives.synced',
      data: { connectionId: props.connectionId },
    });
    return { status: 200, body: this.lists(props.sources) };
  }

  private lists(sources: readonly StubStatusSource[]) {
    return {
      lists: sources
        .filter((source) => StatusStagesStub.statuses(source).size > 0)
        .map((source) => ({
          connectionId: source.connectionId,
          provider: source.provider,
          scopeNodeId: source.scopeNodeId,
          title: source.title,
          account: source.account,
          statuses: [...StatusStagesStub.statuses(source)]
            .toSorted(([left], [right]) => left.localeCompare(right))
            .map(([statusName, defaultStage]) => ({
              statusName,
              defaultStage,
              overrideStage:
                this.chosen.get(
                  StatusStagesStub.key({ ...source, statusName }),
                ) ?? null,
            })),
        })),
    };
  }

  static handles(pathname: string): boolean {
    return pathname === path;
  }

  /** What Settings lists in the objectives scenario: one source per GitHub Project, and the Jira site when the scenario has one. */
  static sources(scenario: string): StubStatusSource[] {
    const github = ['populated', 'sync-error', 'with-jira'].includes(scenario);

    const tasksOf = (item: StubObjective) => [
      ...(item.tasks ?? []),
      ...(item.epics ?? []).flatMap(({ tasks }) => tasks ?? []),
    ];

    const projects = ObjectivesItems.initiatives().map((item) => ({
      connectionId: acmeConnectionId,
      provider: 'github',
      scopeNodeId: item.id,
      title: item.title,
      account: 'acme-labs',
      tasks: tasksOf(item),
    }));

    const site = {
      connectionId: jiraConnectionId,
      provider: 'jira',
      scopeNodeId: '',
      title: 'acme.atlassian.net',
      account: 'Ada Example',
      tasks: JiraObjectivesItems.initiatives().flatMap(tasksOf),
    };

    return [
      ...(github ? projects : []),
      ...(scenario === 'with-jira' ? [site] : []),
    ];
  }

  /** The open tasks’ status names of the source, each with the stage its tasks carry by default. */
  private static statuses(source: StubStatusSource): Map<string, StubStage> {
    return new Map(
      source.tasks
        .filter(({ closed }) => closed !== true)
        .map((task) => [
          StatusStagesRestaging.statusNameOf(task),
          StatusStagesRestaging.defaultStageOf(task),
        ]),
    );
  }

  private static key(props: {
    connectionId: string;
    scopeNodeId: string;
    statusName: string;
  }): string {
    return JSON.stringify([
      props.connectionId,
      props.scopeNodeId,
      props.statusName,
    ]);
  }
}
