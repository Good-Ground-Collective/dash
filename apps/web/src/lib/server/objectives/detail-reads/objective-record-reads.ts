import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import type { ObjectiveActivity } from '#lib/api/objective-activity/objective-activity-contracts.ts';
import { HttpObjectiveAttention } from '#lib/api/objective-attention/http-objective-attention.ts';
import type { ObjectiveAttentionReport } from '#lib/api/objective-attention/objective-attention-contracts.ts';
import type { ObjectiveProfile } from '#lib/api/objective-detail/objective-detail-contracts.ts';
import { HttpObjectives } from '#lib/api/objectives.ts';
import type { ObjectiveNotesState } from '#lib/objectives/notes/objective-notes-state.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';

export const objectiveRecordReadsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveRecordReadsProps = z.input<
  typeof objectiveRecordReadsPropsSchema
>;

type ReadEvent = Pick<AuthPageLoadEvent, 'fetch'>;

const noActivity: ObjectiveActivity = { artifacts: [], waiting: [] };

/** The reads keyed by one objective alone. */
export interface ObjectiveRecords {
  /**
   * What the person's agents published and wait on for the objective's tickets. Empty when the
   * read failed.
   */
  activity: ObjectiveActivity;
  /** What is stuck in the objective. `null` when the read failed. */
  attention: ObjectiveAttentionReport | null;
  /**
   * The engineer and description Mission Control stored for the objective. `null` when the read
   * failed, so the page can tell an unknown engineer from none.
   */
  profile: ObjectiveProfile | null;
  /**
   * What agents and the owner wrote down for the objective, `failed` when Mission Control didn't
   * send it. Reading does not record the notes as seen; the Notes section does once it is shown.
   */
  notes: ObjectiveNotesState;
}

/** What Mission Control holds about one objective. A failed read never fails the page. */
export interface ObjectiveRecordReads {
  /** Every record of the objective, read together. */
  readonly all: (event: ReadEvent, id: string) => Promise<ObjectiveRecords>;
}

export class MissionControlObjectiveRecordReads implements ObjectiveRecordReads {
  private readonly apiBaseUrl: string;

  constructor(props: ObjectiveRecordReadsProps) {
    this.apiBaseUrl = objectiveRecordReadsPropsSchema.parse(props).apiBaseUrl;
  }

  readonly all = async (
    event: ReadEvent,
    id: string,
  ): Promise<ObjectiveRecords> => {
    const [activity, attention, profile, notes] = await Promise.all([
      this.activity(event, id),
      this.attention(event, id),
      this.profile(event, id),
      this.notes(event, id),
    ]);
    return { activity, attention, profile, notes };
  };

  /** `failed` when Mission Control didn’t send the notes. */
  private readonly notes = async (
    event: ReadEvent,
    id: string,
  ): Promise<ObjectiveNotesState> => {
    try {
      const { scope, notes, readAt } = await this.objectives(event).notes({
        id,
      });
      return { status: 'loaded', scope, notes, readAt };
    } catch (error) {
      console.warn(
        `Mission Control did not send the notes of ${id}: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  };

  /** `null` when Mission Control couldn’t say. */
  private readonly profile = async (
    event: ReadEvent,
    id: string,
  ): Promise<ObjectiveProfile | null> => {
    try {
      return await this.objectives(event).detail({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send the detail of ${id}: ${String(error)}`,
      );
      return null;
    }
  };

  /** Empty when the read failed. */
  private readonly activity = async (
    event: ReadEvent,
    id: string,
  ): Promise<ObjectiveActivity> => {
    try {
      return await this.objectives(event).activity({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send the activity over ${id}: ${String(error)}`,
      );
      return noActivity;
    }
  };

  /** What is stuck, `null` when Mission Control couldn’t say. */
  private readonly attention = async (
    event: ReadEvent,
    id: string,
  ): Promise<ObjectiveAttentionReport | null> => {
    try {
      return await new HttpObjectiveAttention({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).attention({ id });
    } catch (error) {
      console.warn(
        `Mission Control did not send what needs attention in ${id}: ${String(error)}`,
      );
      return null;
    }
  };

  private objectives(event: ReadEvent): HttpObjectives {
    return new HttpObjectives({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
  }
}
