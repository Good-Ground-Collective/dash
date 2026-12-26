import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import { StubRequest } from '#support/stub-request.ts';
import { ObjectivesFilterStub } from './objectives-filter-stub.ts';
import { acmeConnectionId, ObjectivesItems } from './objectives-items.ts';
import { ObjectivesAgentWorkStub } from './activity/objectives-agent-work-stub.ts';
import { ObjectivesOrphansStub } from './objectives-orphans-stub.ts';
import type {
  StubObjective,
  StubOverlay,
  TaskRestager,
} from '#support/objectives/stub-objective-types.ts';
import { StatusStagesRestaging } from '#support/objectives/status-stages/status-stages-restaging.ts';
import { StatusStagesStub } from '#support/objectives/status-stages/status-stages-stub.ts';
import { FieldMappingStub } from '#support/objectives/field-mapping/field-mapping-stub.ts';
import { ObjectivesSyncStub } from '#support/objectives/sync/objectives-sync-stub.ts';
import { ObjectivesDetailItems } from './detail/objectives-detail-items.ts';
import { JiraObjectivesItems } from './jira-objectives-items.ts';
import { ScenarioObjectivesItems } from './scenario-objectives-items.ts';
import {
  overlayBodySchema,
  resolutionBodySchema,
  scenarioSchema,
} from './stub-base/stub-objective-schemas.ts';
import type { StubRouteRequest } from './stub-base/stub-route-request.ts';

type Scenario = z.infer<typeof scenarioSchema>;

interface StubJson {
  status: number;
  body: object;
}

/**
 * Mission Control's `GET /objectives` and `PATCH /objectives/:id/overlay` for `MissionControlStub`.
 * `GET` and `PUT /objectives/settings` keep the one filter the page last saved, and
 * `POST /objectives/__stub/clear-filter` clears it.
 * Until a scenario is picked, objectives follow GitHub: none while it isn't connected, the
 * populated tracker once it is. `POST /objectives/__stub/scenario?name=…` picks one,
 * the `sync-error` scenario is the populated tracker whose last read failed, the
 * `with-jira` scenario adds a Jira site's followed idea and epics to it, one dropped key included,
 * the `overview` scenario is one initiative `OverviewObjectivesItems` lays out for the Overview
 * tab, and `overview-truncated` is that initiative after a read that hit a cap,
 * `GET /objectives/:id/detail` answers `ObjectivesDetailItems`,
 * `POST /objectives/__stub/synced` publishes the `objectives.synced` live event,
 * `POST /objectives/__stub/fail-status-change` makes the next status mapping change answer 500,
 * `FieldMappingStub` serves the priority and due date mapping, and
 * `POST /objectives/__stub/claim?id=…` makes the tracker set that item's priority, as if someone
 * set it in GitHub after the page loaded. `POST /objectives/__stub/orphan?id=…&title=…`
 * adds an orphaned objective holding a parked, P2 overlay, with no title when `title` is left
 * out, `ObjectivesAgentWorkStub` serves what is stuck, its mission and notes over the passkeys
 * epic, the notes of the closed Private beta initiative, and its artifacts and waiting questions
 * over the Public launch initiative, `POST /objectives/__stub/vanish?id=…` drops one without the
 * page knowing, so resolving it answers 404, and `GET`/`POST /objectives/orphans` list and resolve
 * them like Mission Control.
 */
export class ObjectivesStub {
  private readonly githubConnected: () => boolean;
  private readonly publish: (frame: { type: string; data: object }) => void;
  private scenario: Scenario | null = null;
  private overlays = ObjectivesStub.seededOverlays();
  private claimed = new Set<string>();
  private readonly orphans = new ObjectivesOrphansStub();
  private readonly agentWork = new ObjectivesAgentWorkStub();
  private readonly filter = new ObjectivesFilterStub();
  private readonly statusStages: StatusStagesStub;
  private readonly fieldMapping: FieldMappingStub;
  private readonly sync = new ObjectivesSyncStub();

  constructor(props: {
    githubConnected: () => boolean;
    publish: (frame: { type: string; data: object }) => void;
  }) {
    this.githubConnected = props.githubConnected;
    this.publish = props.publish;
    this.statusStages = new StatusStagesStub({ publish: props.publish });
    this.fieldMapping = new FieldMappingStub({ publish: props.publish });
  }

  reset(): void {
    this.scenario = null;
    this.overlays = ObjectivesStub.seededOverlays();
    this.claimed = new Set();
    this.orphans.reset();
    this.agentWork.reset();
    this.filter.reset();
    this.statusStages.reset();
    this.fieldMapping.reset();
    this.sync.reset();
  }

  /** Whether any initiative exists in any status, as the setup checklist asks. */
  anyInitiative(): boolean {
    return this.current() === 'populated' || this.current() === 'with-jira';
  }

  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<void> {
    const reply = this.route({
      method: props.request.method ?? 'GET',
      body: await StubRequest.body(props.request),
      url: props.url,
      signedIn: props.signedIn,
    });
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: StubRouteRequest): StubJson {
    const { url } = props;
    const filter = this.filter.answer({
      pathname: url.pathname,
      method: props.method,
      body: props.body,
    });
    if (
      filter !== null &&
      (props.signedIn || url.pathname.includes('__stub'))
    ) {
      return filter;
    }
    if (url.pathname === '/objectives/__stub/scenario') {
      this.scenario = scenarioSchema.parse(url.searchParams.get('name'));
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (url.pathname === '/objectives/__stub/synced') return this.synced();
    if (url.pathname === '/objectives/__stub/claim') {
      this.claimed.add(url.searchParams.get('id') ?? '');
      return { status: 200, body: { claimed: [...this.claimed] } };
    }
    const hooked = this.hook(props);
    if (hooked !== null) return hooked;
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.current() === 'failing') {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }

    if (StatusStagesStub.handles(url.pathname)) {
      return this.statusStages.answer({
        method: props.method,
        url,
        body: props.body,
        sources: StatusStagesStub.sources(this.current()),
      });
    }
    if (FieldMappingStub.handles(url.pathname)) {
      return this.fieldMapping.answer({ ...props, scenario: this.current() });
    }
    if (ObjectivesSyncStub.handles(url.pathname)) {
      return this.sync.start(url.pathname);
    }
    if (url.pathname === '/objectives/orphans') {
      return { status: 200, body: { orphans: this.orphans.list() } };
    }
    const resolve = /^\/objectives\/orphans\/(?<id>[^/]+)\/resolve$/u.exec(
      url.pathname,
    );
    if (resolve?.groups?.['id'] !== undefined) {
      return this.resolve(decodeURIComponent(resolve.groups['id']), props.body);
    }

    const overlay = /^\/objectives\/(?<id>[^/]+)\/overlay$/u.exec(url.pathname);
    if (overlay?.groups?.['id'] !== undefined) {
      return this.edit(overlay.groups['id'], props.body);
    }
    const statuses = (url.searchParams.get('status') ?? 'active').split(',');
    return { status: 200, body: this.list(statuses) };
  }

  private hook(props: StubRouteRequest): StubJson | null {
    return (
      ObjectivesDetailItems.answer(props.url) ??
      this.orphans.hook(props.url) ??
      this.statusStages.hook(props.url) ??
      this.fieldMapping.hook(props.url) ??
      this.sync.hook({ url: props.url, publish: this.publish }) ??
      this.agentWork.answer({ ...props, publish: this.publish })
    );
  }

  private list(statuses: readonly string[]) {
    const scenario = this.current();
    if (scenario === 'not-connected') {
      return { connections: [], initiatives: [] };
    }
    const connection = {
      id: acmeConnectionId,
      provider: 'github',
      accountLogin: 'acme-labs',
      site: null,
      lastSyncedAt: scenario === 'first-sync' ? null : ObjectivesItems.ago(6),
      lastError:
        scenario === 'sync-error' ? 'GitHub rate-limited the read.' : null,
      truncated:
        scenario === 'first-sync' ? null : scenario === 'overview-truncated',
      ...this.sync.overrides(),
    };
    const items = ScenarioObjectivesItems.of(scenario);
    const shown = (wire: { status: string }) => statuses.includes(wire.status);
    const initiatives = items
      .map((item) => {
        const restage = this.statusStages.restagerOf(item);
        return {
          ...this.wire(item, restage),
          tasks: ObjectivesItems.tasks(item, restage),
          standalone:
            item.provider === 'jira' && (item.epics ?? []).length === 0,
          epics: (item.epics ?? [])
            .map((epic) => ({
              ...this.wire(epic, restage),
              tasks: ObjectivesItems.tasks(epic, restage),
              dueAfterInitiative: epic.dueAfterInitiative ?? false,
            }))
            .filter(shown),
        };
      })
      .filter(shown);
    return {
      connections:
        scenario === 'with-jira'
          ? [connection, JiraObjectivesItems.connection()]
          : [connection],
      initiatives,
    };
  }

  private synced(): StubJson {
    const data = { connectionId: acmeConnectionId };
    this.publish({ type: 'objectives.synced', data });
    return { status: 200, body: { published: true } };
  }

  private resolve(id: string, body: string): StubJson {
    const orphan = this.orphans.get(id);
    if (orphan === undefined) {
      return { status: 404, body: { code: 'ORPHAN_NOT_FOUND' } };
    }
    const resolution = resolutionBodySchema.parse(JSON.parse(body || '{}'));
    if (resolution.action === 'keep') {
      orphan.kept = true;
      return { status: 200, body: { overlay: null, droppedFields: [] } };
    }
    if (resolution.action === 'delete') {
      this.orphans.delete(id);
      return { status: 200, body: { overlay: null, droppedFields: [] } };
    }

    const target = ObjectivesItems.initiatives()
      .flatMap((item) => [item, ...(item.epics ?? [])])
      .find((item) => item.id === resolution.targetNodeId);
    if (target === undefined) {
      return { status: 404, body: { code: 'OBJECTIVE_NOT_FOUND' } };
    }
    if (this.overlays.has(target.id)) {
      return { status: 409, body: { code: 'TARGET_HAS_OVERLAY' } };
    }

    const priorityOwned =
      target.priority !== null || this.claimed.has(target.id);
    const moved: StubOverlay = {
      ...orphan.overlay,
      priority: priorityOwned ? null : orphan.overlay.priority,
    };
    this.overlays.set(target.id, moved);
    this.orphans.delete(id);
    return {
      status: 200,
      body: {
        overlay: { id: target.id, ...moved },
        droppedFields:
          priorityOwned && orphan.overlay.priority !== null ? ['priority'] : [],
      },
    };
  }

  private edit(id: string, body: string): StubJson {
    const known = ObjectivesItems.initiatives()
      .flatMap((item) => [item, ...(item.epics ?? [])])
      .find((item) => item.id === id);
    if (known === undefined || this.current() !== 'populated') {
      return { status: 404, body: { code: 'OBJECTIVE_NOT_FOUND' } };
    }
    const changes = overlayBodySchema.parse(JSON.parse(body || '{}'));
    const owned =
      ((changes.priority ?? null) !== null &&
        (known.priority !== null || this.claimed.has(id))) ||
      ((changes.dueDate ?? null) !== null && known.dueDate !== null) ||
      ((changes.manualProgress ?? null) !== null && known.progress !== null);
    if (owned) {
      return { status: 409, body: { code: 'TRACKER_OWNS_FIELD' } };
    }

    const before = this.overlays.get(id);
    const kept = <T>(next: T | undefined, previous: T): T =>
      next === undefined ? previous : next;
    const saved: StubOverlay = {
      parked: kept(changes.parked, before?.parked ?? false),
      manualProgress: kept(
        changes.manualProgress,
        before?.manualProgress ?? null,
      ),
      priority: kept(changes.priority, before?.priority ?? null),
      dueDate: kept(changes.dueDate, before?.dueDate ?? null),
    };
    this.overlays.set(id, saved);
    return { status: 200, body: { id, ...saved } };
  }

  private wire(item: StubObjective, restage: TaskRestager) {
    return StatusStagesRestaging.restaged({
      item,
      restage,
      wired: ObjectivesItems.wire({
        item,
        overlay: this.overlays.get(item.id),
        claimed: this.claimed.has(item.id),
      }),
    });
  }

  private current(): Scenario {
    if (this.scenario !== null) return this.scenario;
    return this.githubConnected() ? 'populated' : 'not-connected';
  }

  /** Dash's own values the populated scenario starts with: the Partner portal epic is parked. */
  private static seededOverlays(): Map<string, StubOverlay> {
    return new Map([
      [
        'E_partners',
        { parked: true, manualProgress: null, priority: null, dueDate: null },
      ],
    ]);
  }
}
