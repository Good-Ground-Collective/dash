import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { ObjectiveProfile } from '#lib/api/objective-detail/objective-detail-contracts.ts';
import type { ObjectiveActivity } from '#lib/api/objective-activity/objective-activity-contracts.ts';
import type {
  MissionChat,
  ObjectiveMissionRead,
  ObjectiveMissionReport,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import { ObjectiveNoteArea } from '#lib/objectives/notes/objective-note-area.ts';
import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';
import type { ObjectiveResearchState } from '#lib/tasks/objective-research-state.ts';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import { ObjectiveConnections } from '#lib/objectives/connections/objective-connections.ts';
import {
  type MissionStartOffer,
  MissionStartOffers,
} from '#lib/objectives/mission-start/mission-start-offers.ts';
import type { ObjectivesRead } from '#lib/server/objectives-loader.ts';
import { MissionStartReader } from '#lib/server/objectives/mission-start/mission-start-reader.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { ObjectiveResearchReader } from '#lib/server/objectives/objective-research-reader.ts';
import {
  MissionControlObjectivePageReads,
  type ObjectivePageReads,
} from '#lib/server/objectives/objective-page-reads.ts';

const notAnObjective = 'That objective isn’t in your trackers.';

export const objectiveDetailLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveDetailLoaderProps = z.input<
  typeof objectiveDetailLoaderPropsSchema
>;

export type ObjectiveDetailPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params' | 'url'>;

class ObjectiveDetailLoaderMission {
  /** The mission only when it ran over this very objective: an epic inside a running initiative mission shows none of its own. */
  static ownTo(props: {
    objective: InitiativeObjective | EpicObjective;
    mission: ObjectiveMissionReport | null;
  }): ObjectiveMissionReport | null {
    const { objective, mission } = props;
    if (mission === null) return null;
    const kind = 'epics' in objective ? 'initiative' : 'epic';
    return mission.status.scope.kind === kind ? mission : null;
  }
}

/** The objective, or `failed` when Mission Control didn't send the objectives. */
export type ObjectiveDetailState =
  | {
      status: 'loaded';
      objective: InitiativeObjective | EpicObjective;
      /** Whether the last read of the objective's connection hit a cap, so lists are partial. */
      truncated: boolean;
    }
  | { status: 'failed' };

export interface ObjectiveDetailPageData {
  detail: ObjectiveDetailState;
  /** The latest mission over this epic or initiative. `null` when no mission ran over it directly, or the read failed. */
  mission: ObjectiveMissionReport | null;
  /** The mission the person started on this objective from Dash. `null` as for `mission`. */
  missionChat: MissionChat | null;
  /** What the Start mission sheet is filled from, `null` when a mission can't be started here. */
  missionStart: MissionStartOffer | null;
  /** What the person's agents published and wait on for the objective's tickets. Empty when the read failed. */
  activity: ObjectiveActivity;
  /** The engineer and description Mission Control stored for the objective. `null` when the read failed, so the page can tell an unknown engineer from none. */
  profile: ObjectiveProfile | null;
  /**
   * What agents and the owner wrote down for the objective, `failed` when Mission Control didn't
   * send it. Reading does not record the notes as seen; the Notes section does once it is shown.
   */
  notes: ObjectiveNotesState;
  /** The research threads linked to the objective and the benches a new question can go to. */
  research: ObjectiveResearchState;
  /** The area of problems the address asks to see, `null` for all of them. */
  area: string | null;
}

const noMission: ObjectiveMissionRead = { mission: null, missionChat: null };

const noActivity: ObjectiveActivity = { artifacts: [], waiting: [] };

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

  constructor(props: ObjectiveDetailLoaderProps) {
    this.apiBaseUrl = objectiveDetailLoaderPropsSchema.parse(props).apiBaseUrl;
    this.reads = new MissionControlObjectivePageReads({
      apiBaseUrl: this.apiBaseUrl,
    });
  }

  readonly load = async (
    event: ObjectiveDetailPageEvent,
  ): Promise<ObjectiveDetailPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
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
    const [read, ownRead, activity, profile, notes, research, missionStart] =
      await Promise.all([
        objectivesRead,
        missionRead,
        this.activity(event, id),
        this.profile(event, id),
        this.notes(event, id),
        researchRead,
        this.missionStart(event, {
          id,
          objectivesRead,
          missionRead,
          researchRead,
        }),
      ]);
    const { mission, missionChat } = ownRead ?? noMission;
    const area = ObjectiveNoteArea.of(event.url);
    const reads = { activity, profile, notes, research, area };
    if (read.status === 'failed') {
      return {
        detail: { status: 'failed' },
        mission: null,
        missionStart: null,
        missionChat: null,
        ...reads,
      };
    }

    const objective = ObjectiveDetail.find({
      initiatives: read.objectives.initiatives,
      id,
    });
    if (objective === null) error(404, notAnObjective);
    const truncated = ObjectiveConnections.truncatedRead({
      connections: read.objectives.connections,
      objective,
    });
    return {
      detail: { status: 'loaded', objective, truncated },
      mission: ObjectiveDetailLoaderMission.ownTo({ objective, mission }),
      missionChat,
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

  private research(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveResearchState> {
    return ObjectiveResearchReader.read({
      client: new HttpTasks({ baseUrl: this.apiBaseUrl, fetch: event.fetch }),
      objectiveId: id,
    });
  }

  private async notes(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveNotesState> {
    const objectives = new HttpObjectives({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const { scope, notes, readAt } = await objectives.notes({ id });
      return { status: 'loaded', scope, notes, readAt };
    } catch (error) {
      console.warn(
        `Mission Control did not send the notes of ${id}: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }

  private async profile(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveProfile | null> {
    try {
      return await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).detail({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send the detail of ${id}: ${String(error)}`,
      );
      return null;
    }
  }

  private async activity(
    event: ObjectiveDetailPageEvent,
    id: string,
  ): Promise<ObjectiveActivity> {
    try {
      return await new HttpObjectives({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).activity({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send the activity over ${id}: ${String(error)}`,
      );
      return noActivity;
    }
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
