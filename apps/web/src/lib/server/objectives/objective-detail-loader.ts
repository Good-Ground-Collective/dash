import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';
import {
  HttpMissionControl,
  missionControlBaseUrlSchema,
} from '#lib/api/mission-control.ts';
import type {
  MissionChat,
  ObjectiveMissionRead,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import type { ObjectiveResearchState } from '#lib/tasks/objective-research-state.ts';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import { ObjectivePageDependencies } from '#lib/objectives/detail/objective-page-dependencies.ts';
import { ObjectiveConnections } from '#lib/objectives/connections/objective-connections.ts';
import {
  type MissionStartOffer,
  MissionStartOffers,
} from '#lib/objectives/mission-start/mission-start-offers.ts';
import type { ObjectivesRead } from '#lib/server/objectives-loader.ts';
import { MissionStartReader } from '#lib/server/objectives/mission-start/mission-start-reader.ts';
import {
  MissionControlObjectiveRecordReads,
  type ObjectiveRecordReads,
  type ObjectiveRecords,
} from '#lib/server/objectives/detail-reads/objective-record-reads.ts';
import {
  type MissionChatLoader,
  MissionControlMissionChatLoader,
} from '#lib/server/objectives/mission-chat/mission-chat-loader.ts';
import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';
import { ObjectiveResearchReader } from '#lib/server/objectives/objective-research-reader.ts';
import {
  MissionControlObjectivePageReads,
  type ObjectivePageReads,
} from '#lib/server/objectives/objective-page-reads.ts';
import {
  type ShownMission,
  ShownObjectiveMission,
} from '#lib/server/objectives/shown-mission/shown-objective-mission.ts';

const notAnObjective = 'That objective isn’t in your trackers.';

export const objectiveDetailLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveDetailLoaderProps = z.input<
  typeof objectiveDetailLoaderPropsSchema
>;

/** No `parent`: asking for it would run the layout's transcript read with every read of the page. */
export type ObjectiveDetailPageEvent = Pick<
  ServerLoadEvent,
  'fetch' | 'params' | 'url' | 'depends'
> & {
  locals: Pick<ServerLoadEvent['locals'], 'hasSessionCookie'>;
};

/** The objective, or `failed` when Mission Control didn't send the objectives. */
export type ObjectiveDetailState =
  | {
      status: 'loaded';
      objective: InitiativeObjective | EpicObjective;
      /** Whether the last read of the objective's connection hit a cap, so lists are partial. */
      truncated: boolean;
      /** The connection the objective was read from, with when and how it last synced. */
      connection: Objectives['connections'][number] | null;
    }
  | { status: 'failed' };

export interface ObjectiveDetailPageData
  extends ShownMission, ObjectiveRecords {
  detail: ObjectiveDetailState;
  /** The mission the person started on this objective from Dash. `null` as for `mission`. */
  missionChat: MissionChat | null;
  /** The task of `missionChat`, `null` with no mission chat. */
  missionChatTask: TaskChatState | null;
  /** What the Start mission sheet is filled from, `null` when a mission can't be started here. */
  missionStart: MissionStartOffer | null;
  /** The research threads linked to the objective and the benches a new question can go to. */
  research: ObjectiveResearchState;
  /** The area of problems the address asks to see, `null` for all of them. */
  area: string | null;
}

const noMission: ObjectiveMissionRead = { mission: null, missionChat: null };

/** What the page holds of an objective it could not read. */
const unreadObjective = {
  detail: { status: 'failed' },
  mission: null,
  coveringInitiative: null,
  missionStart: null,
  missionChat: null,
  missionChatTask: null,
} as const;

/** Finds one objective for its page among the objectives Mission Control already sends. A failed read never fails the page. */
export interface ObjectiveDetailLoader {
  /** `/objectives/[id]`, for a signed-in person. Answers 404 for an id that is no initiative or epic they follow. */
  readonly load: (
    event: ObjectiveDetailPageEvent,
  ) => Promise<ObjectiveDetailPageData>;
}

export class MissionControlObjectiveDetailLoader implements ObjectiveDetailLoader {
  private readonly apiBaseUrl: string;
  private readonly reads: ObjectivePageReads;
  private readonly records: ObjectiveRecordReads;
  private readonly chats: MissionChatLoader;

  constructor(props: ObjectiveDetailLoaderProps) {
    this.apiBaseUrl = objectiveDetailLoaderPropsSchema.parse(props).apiBaseUrl;
    this.reads = new MissionControlObjectivePageReads({
      apiBaseUrl: this.apiBaseUrl,
    });
    this.records = new MissionControlObjectiveRecordReads({
      apiBaseUrl: this.apiBaseUrl,
    });
    this.chats = new MissionControlMissionChatLoader({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly load = async (
    event: ObjectiveDetailPageEvent,
  ): Promise<ObjectiveDetailPageData> => {
    event.depends(ObjectivePageDependencies.DETAIL);
    if (!(await this.signedIn(event))) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }
    const id = event.params['id'];
    if (id === undefined) error(404, notAnObjective);

    const objectivesRead = this.reads.everyObjective(event);
    const missionRead = this.mission(event, id);
    const researchRead = this.research(event, id);
    const chatTaskRead = this.chatTask(event, missionRead);
    const [read, ownRead, records, research, missionStart, missionChatTask] =
      await Promise.all([
        objectivesRead,
        missionRead,
        this.records.all(event, id),
        researchRead,
        this.missionStart(event, {
          id,
          objectivesRead,
          missionRead,
          researchRead,
        }),
        chatTaskRead,
      ]);
    const { mission, missionChat } = ownRead ?? noMission;
    const area = ObjectiveNoteArea.of(event.url);
    const reads = { ...records, research, area };
    if (read.status === 'failed') {
      return { ...unreadObjective, ...reads };
    }

    const { initiatives } = read.objectives;
    const objective = ObjectiveDetail.find({ initiatives, id });
    if (objective === null) error(404, notAnObjective);
    const from = { connections: read.objectives.connections, objective };
    const truncated = ObjectiveConnections.truncatedRead(from);
    const connection = ObjectiveConnections.of(from);
    return {
      detail: { status: 'loaded', objective, truncated, connection },
      ...ShownObjectiveMission.on({ objective, initiatives, mission }),
      missionChat,
      missionChatTask,
      missionStart,
      ...reads,
    };
  };

  /**
   * A mission over an initiative is read only there, so an epic asks each initiative it is in, as
   * soon as the objectives name them and without waiting for the page's other reads.
   */
  private async missionStart(
    event: ObjectiveDetailPageEvent,
    props: {
      id: string;
      objectivesRead: Promise<ObjectivesRead>;
      missionRead: Promise<ObjectiveMissionRead | null>;
      researchRead: Promise<ObjectiveResearchState>;
    },
  ): Promise<MissionStartOffer | null> {
    const sheetReads = MissionStartReader.read({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    const [read, mission] = await Promise.all([
      props.objectivesRead,
      props.missionRead,
    ]);
    if (read.status === 'failed' || mission === null) return null;
    const { initiatives } = read.objectives;
    const objective = ObjectiveDetail.find({ initiatives, id: props.id });
    if (objective === null) return null;

    const placed = MissionStartOffers.parentsOf({ objective, initiatives });
    const [parents, reads, { benches }] = await Promise.all([
      Promise.all(
        placed.map(async ({ id, title }) => ({
          title,
          mission: await this.mission(event, id),
        })),
      ),
      sheetReads,
      props.researchRead,
    ]);
    return MissionStartOffers.of({
      objective,
      parents,
      mission,
      benches,
      reads,
      now: new Date(),
    });
  }

  private async signedIn(event: ObjectiveDetailPageEvent): Promise<boolean> {
    if (!event.locals.hasSessionCookie) return false;

    try {
      const viewer = await new HttpMissionControl({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).getViewer();
      return viewer !== null;
    } catch (error) {
      console.warn(
        `Mission Control did not return the viewer: ${String(error)}`,
      );
      return false;
    }
  }

  private async chatTask(
    event: ObjectiveDetailPageEvent,
    missionRead: Promise<ObjectiveMissionRead | null>,
  ): Promise<TaskChatState | null> {
    const chat = (await missionRead)?.missionChat ?? null;
    return this.chats.task({ fetch: event.fetch, chat });
  }

  private research(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveResearchState> {
    return ObjectiveResearchReader.read({
      client: new HttpTasks({ baseUrl: this.apiBaseUrl, fetch: event.fetch }),
      objectiveId: id,
    });
  }

  private async mission(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveMissionRead | null> {
    try {
      return await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).mission({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send the mission over ${id}: ${String(error)}`,
      );
      return null;
    }
  }
}
