import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type {
  EpicObjective,
  InitiativeObjective,
} from '#lib/api/objectives-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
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

/** The objective, or `failed` when Mission Control didn't send the objectives. */
export type ObjectiveDetailState =
  | { status: 'loaded'; objective: InitiativeObjective | EpicObjective }
  | { status: 'failed' };

export interface ObjectiveDetailPageData {
  detail: ObjectiveDetailState;
}

/** Finds one objective for its page among the objectives Mission Control already sends. A failed read never fails the page. */
export interface ObjectiveDetailLoader {
  /** `/objectives/[id]`, for a signed-in person. Answers 404 for an id that is no initiative or epic they follow. */
  readonly load: (
    event: ObjectiveDetailPageEvent,
  ) => Promise<ObjectiveDetailPageData>;
}

export class MissionControlObjectiveDetailLoader implements ObjectiveDetailLoader {
  private readonly reads: ObjectivePageReads;

  constructor(props: ObjectiveDetailLoaderProps) {
    this.reads = new MissionControlObjectivePageReads({
      apiBaseUrl: objectiveDetailLoaderPropsSchema.parse(props).apiBaseUrl,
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

    const read = await this.reads.everyObjective(event);
    if (read.status === 'failed') return { detail: { status: 'failed' } };

    const objective = ObjectiveDetail.find({
      initiatives: read.objectives.initiatives,
      id,
    });
    if (objective === null) error(404, notAnObjective);
    return { detail: { status: 'loaded', objective } };
  };
}
